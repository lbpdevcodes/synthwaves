import { env } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signedBlobId, verifiedBlobId } from "../../src/storage/blob-redirect";
import { resetLibrary } from "../support/library";
import { testBucket, type TestBucket } from "../support/bucket";
import { sendJson } from "../support/rest";
import { createListener } from "../support/subsonic";
import { readLink } from "../support/links";

const MIB = 1024 * 1024;
const FILE = { filename: "Heat.mp4", byte_size: "6", checksum: "sum==", content_type: "video/mp4" };

let bucket: TestBucket;

beforeEach(async () => {
  await resetLibrary();
  await createListener();
  bucket = await testBucket();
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
  it("makes the blob, starts its upload, and answers the part size", async () => {
    const { status, body } = await start();

    const blob = (await one("SELECT id, key, content_type FROM active_storage_blobs"))!;
    expect([status, body]).toEqual([
      201,
      { signed_id: body.signed_id, upload_id: expect.any(String), part_size: 64 * MIB },
    ]);
    expect(await verifiedBlobId(env, body.signed_id as string)).toBe(blob.id);
    expect(bucket.calls).toEqual([{ method: "createMultipartUpload", key: blob.key }]);
  });

  it("refuses a file that 10,000 parts can't hold", async () => {
    const { status, body } = await start({ ...FILE, byte_size: String(2_000_000_000_000) });

    expect([status, body]).toEqual([422, { error: "storage doesn't take a file that large" }]);
    expect(await blobCount()).toBe(0);
  });

  it("asks for the file name, size and checksum, in that order", async () => {
    const { status, body } = await start({ byte_size: "6" });

    expect([status, body]).toEqual([422, { error: "param is missing or the value is empty or invalid: filename" }]);
    expect((await start({ filename: "Heat.mp4", byte_size: "6" })).body).toEqual({
      error: "param is missing or the value is empty or invalid: checksum",
    });
  });

  it("keeps no blob when storage refuses to start the upload", async () => {
    bucket.failNext("Unspecified error (0)");

    const { status, body } = await start();

    expect([status, body]).toEqual([422, { error: "storage refused it: Unspecified error (0)" }]);
    expect(await blobCount()).toBe(0);
  });
});

describe("POST /api/import/multipart_upload/parts", () => {
  it("answers an hour-long link that takes the part, for its size and checksum", async () => {
    const upload = await started();

    const { status, body } = await part({ ...upload, part_number: "3", byte_size: "2", checksum: "part==" });

    const blob = (await one("SELECT key FROM active_storage_blobs"))!;
    expect(status).toBe(201);
    expect(readLink(body.url as string)).toMatchObject({
      for: "part",
      key: blob.key,
      uploadId: upload.upload_id,
      number: 3,
      byteSize: 2,
      checksum: "part==",
      lasts: 3600,
    });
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
  // Storage takes a part under 5 MiB only as the last.
  const FULL = 5 * MIB;

  async function send(upload: { signed_id: string; upload_id: string }, number: number, bytes: Uint8Array) {
    const checksum = createHash("md5").update(bytes).digest("base64");
    const { body } = await part({ ...upload, part_number: String(number), byte_size: String(bytes.length), checksum });
    const answer = await exports.default.fetch(body.url as string, { method: "PUT", body: bytes });
    return { part_number: String(number), etag: answer.headers.get("etag") };
  }

  it("joins the parts in part-number order and answers the signed id", async () => {
    const { body: upload } = await start({ ...FILE, byte_size: String(FULL + 3) });
    const ids = { signed_id: upload.signed_id as string, upload_id: upload.upload_id as string };
    const second = await send(ids, 2, new Uint8Array([4, 5, 6]));
    const first = await send(ids, 1, new Uint8Array(FULL).fill(1));

    const { status, body } = await complete({ ...ids, parts: [second, first] });

    const blob = (await one("SELECT key FROM active_storage_blobs"))!;
    expect([status, body]).toEqual([200, { signed_id: ids.signed_id }]);
    const { bytes } = (await bucket.object(blob.key as string))!;
    expect([bytes.length, bytes[0], [...bytes.slice(-3)]]).toEqual([FULL + 3, 1, [4, 5, 6]]);
  });

  it("deletes a joined file of the wrong size", async () => {
    const upload = await started();
    const only = await send(upload, 1, new Uint8Array([1, 2, 3]));

    const { status, body } = await complete({ ...upload, parts: [only] });

    expect([status, body]).toEqual([422, { error: "storage holds 3 bytes of the 6 sent" }]);
    expect(await bucket.keys()).toEqual([]);
  });

  it("names storage's refusal", async () => {
    const upload = await started();

    const { status, body } = await complete({ ...upload, parts: [{ part_number: "1", etag: "never sent" }] });

    expect([status, body.error]).toEqual([
      422,
      expect.stringMatching(/^storage refused it: .*parts could not be found/),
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

    expect((await abort(upload)).status).toBe(204);

    const { key } = (await one("SELECT key FROM active_storage_blobs")) as { key: string };
    await expect(env.MEDIA.resumeMultipartUpload(key, upload.upload_id).uploadPart(1, "x")).rejects.toThrow(
      "does not exist",
    );
  });

  it("answers 204 for an upload storage no longer has", async () => {
    const upload = await started();
    vi.spyOn(Object.getPrototypeOf(env.MEDIA), "resumeMultipartUpload").mockReturnValue({
      abort: () =>
        Promise.reject(new Error("abortMultipartUpload: The specified multipart upload does not exist. (10024)")),
    });

    expect((await abort(upload)).status).toBe(204);
  });

  it("crashes when storage refuses otherwise", async () => {
    const upload = await started();

    expect((await abort({ ...upload, upload_id: "nonsense" })).status).toBe(500);
  });
});
