import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signedBlobId, verifiedBlobId } from "../../src/storage/blob-redirect";
import { resetLibrary } from "../support/library";
import { fakeBucket } from "../support/bucket";
import { sendJson } from "../support/rest";
import { createListener } from "../support/subsonic";

const MIB = 1024 * 1024;
const FILE = { filename: "Heat.mp4", byte_size: "6", checksum: "sum==", content_type: "video/mp4" };

let bucket: ReturnType<typeof fakeBucket>;

beforeEach(async () => {
  await resetLibrary();
  await createListener();
  bucket = fakeBucket();
});

afterEach(() => vi.restoreAllMocks());

const one = (sql: string) => env.DB.prepare(sql).first<Record<string, unknown>>();
const blobCount = async () => (await one("SELECT count(*) AS n FROM active_storage_blobs"))!.n;
const start = (body: Record<string, unknown> = FILE) => sendJson("POST", "/api/import/multipart_upload", body);
const part = (body: Record<string, unknown>) => sendJson("POST", "/api/import/multipart_upload/parts", body);
const complete = (body: Record<string, unknown>) => sendJson("POST", "/api/import/multipart_upload/completion", body);
const abort = (body: Record<string, unknown>) => sendJson("DELETE", "/api/import/multipart_upload", body);

async function started() {
  const { body } = await start();
  return { signed_id: body.signed_id as string, upload_id: body.upload_id as string };
}

describe("POST /api/import/multipart_upload", () => {
  it("makes the blob, starts its upload with the headers a single PUT sends, and answers the part size", async () => {
    const { status, body } = await start();

    const blob = (await one("SELECT id, key, content_type FROM active_storage_blobs"))!;
    expect([status, body]).toEqual([201, { signed_id: body.signed_id, upload_id: "upload-1", part_size: 100 * MIB }]);
    expect(await verifiedBlobId(env, body.signed_id as string)).toBe(blob.id);
    expect(bucket.requests).toEqual([{ method: "POST", path: bucket.pathOf(blob.key as string) }]);
  });

  it("makes the parts bigger when 100 MiB parts would need more than 10,000", async () => {
    const { body } = await start({ ...FILE, byte_size: String(2_000_000_000_000) });

    expect(body.part_size).toBe(200_000_000);
  });

  it("asks for the file name, size and checksum, in that order", async () => {
    const { status, body } = await start({ byte_size: "6" });

    expect([status, body]).toEqual([422, { error: "param is missing or the value is empty or invalid: filename" }]);
    expect((await start({ filename: "Heat.mp4", byte_size: "6" })).body).toEqual({
      error: "param is missing or the value is empty or invalid: checksum",
    });
  });

  it("keeps no blob when storage refuses to start the upload", async () => {
    bucket.failNext(403, "AccessDenied", "Access Denied");

    const { status, body } = await start();

    expect([status, body]).toEqual([422, { error: "storage refused it (AccessDenied): Access Denied" }]);
    expect(await blobCount()).toBe(0);
  });
});

describe("POST /api/import/multipart_upload/parts", () => {
  it("answers a PUT for the part, signed with its size and checksum", async () => {
    const upload = await started();

    const { status, body } = await part({ ...upload, part_number: "3", byte_size: "2", checksum: "part==" });

    const blob = (await one("SELECT key FROM active_storage_blobs"))!;
    const url = new URL(body.url as string);
    expect(status).toBe(201);
    expect(url.pathname).toBe(bucket.pathOf(blob.key as string));
    expect(url.searchParams.get("partNumber")).toBe("3");
    expect(url.searchParams.get("uploadId")).toBe("upload-1");
    expect(url.searchParams.get("X-Amz-Expires")).toBe("300");
    expect(url.searchParams.get("X-Amz-SignedHeaders")).toBe("content-length;content-md5;host");
    expect(body.headers).toEqual({ "Content-MD5": "part==" });
  });

  it("refuses a part number outside 1 to 10,000", async () => {
    const upload = await started();

    for (const number of ["0", "10001"])
      expect((await part({ ...upload, part_number: number, byte_size: "2", checksum: "x" })).body).toEqual({
        error: `part number ${number} is outside 1 to 10000`,
      });
  });

  it("refuses a signed id this Worker didn't sign", async () => {
    const { status, body } = await part({
      signed_id: "bogus",
      upload_id: "upload-1",
      part_number: "1",
      byte_size: "2",
      checksum: "x",
    });

    expect([status, body]).toEqual([422, { error: "invalid signed blob ID" }]);
  });

  it("asks for the upload before the part", async () => {
    const { body } = await part({ signed_id: "bogus" });

    expect(body).toEqual({ error: "param is missing or the value is empty or invalid: upload_id" });
  });

  it("answers 404 for a blob that is gone", async () => {
    const { status } = await part({
      signed_id: await signedBlobId(env, 999),
      upload_id: "upload-1",
      part_number: "1",
      byte_size: "2",
      checksum: "x",
    });

    expect(status).toBe(404);
  });
});

describe("POST /api/import/multipart_upload/completion", () => {
  async function uploadParts(upload: { signed_id: string; upload_id: string }, parts: [number, number[]][]) {
    for (const [number, bytes] of parts) {
      const { body } = await part({ ...upload, part_number: String(number), byte_size: "3", checksum: "x" });
      await fetch(body.url as string, { method: "PUT", body: new Uint8Array(bytes) });
    }
  }

  it("joins the parts in part-number order and answers the signed id", async () => {
    const upload = await started();
    await uploadParts(upload, [
      [2, [4, 5, 6]],
      [1, [1, 2, 3]],
    ]);

    const { status, body } = await complete({
      ...upload,
      parts: [
        { part_number: "2", etag: '"etag-2"' },
        { part_number: "1", etag: '"etag-1"' },
      ],
    });

    const blob = (await one("SELECT key FROM active_storage_blobs"))!;
    expect([status, body]).toEqual([200, { signed_id: upload.signed_id }]);
    expect([...bucket.object(blob.key as string)!.bytes]).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("deletes a joined file of the wrong size", async () => {
    const upload = await started();
    await uploadParts(upload, [[1, [1, 2, 3]]]);

    const { status, body } = await complete({ ...upload, parts: [{ part_number: "1", etag: '"etag-1"' }] });

    const blob = (await one("SELECT key FROM active_storage_blobs"))!;
    expect([status, body]).toEqual([422, { error: "storage holds 3 bytes of the 6 sent" }]);
    expect(bucket.object(blob.key as string)).toBeUndefined();
  });

  it("names storage's refusal", async () => {
    const upload = await started();

    const { status, body } = await complete({
      signed_id: upload.signed_id,
      upload_id: "gone",
      parts: [{ part_number: "1", etag: "x" }],
    });

    expect([status, body]).toEqual([
      422,
      { error: "storage refused it (NoSuchUpload): The specified upload does not exist." },
    ]);
  });

  it("asks for the parts, and each part's number and etag", async () => {
    const upload = await started();

    expect((await complete({ ...upload, parts: [] })).body).toEqual({
      error: "param is missing or the value is empty or invalid: parts",
    });
    expect((await complete({ ...upload, parts: [{ part_number: "1" }] })).body).toEqual({
      error: "param is missing or the value is empty or invalid: etag",
    });
  });
});

describe("DELETE /api/import/multipart_upload", () => {
  it("throws the parts away", async () => {
    const upload = await started();

    const { status } = await abort(upload);

    expect(status).toBe(204);
    expect(bucket.uploads.size).toBe(0);
  });

  it("answers 204 for an upload storage no longer has", async () => {
    const upload = await started();

    expect((await abort({ ...upload, upload_id: "gone" })).status).toBe(204);
  });

  it("crashes when storage refuses otherwise", async () => {
    const upload = await started();
    bucket.failNext(403, "AccessDenied", "Access Denied");

    expect((await abort(upload)).status).toBe(500);
  });
});
