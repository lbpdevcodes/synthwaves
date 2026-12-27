import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { verifiedBlobId } from "../../src/storage/blob-redirect";
import { resetLibrary } from "../support/library";
import { testBucket, type TestBucket } from "../support/bucket";
import { sendJson } from "../support/rest";
import { createListener } from "../support/subsonic";
import { readLink } from "../support/links";

const FILE = { filename: "Heat (1995).mp4", byte_size: "1234", checksum: "1B2M2Y8AsgTpgAmY7PhCfg==" };

let bucket: TestBucket;

beforeEach(async () => {
  await resetLibrary();
  await createListener();
  bucket = await testBucket();
});

afterEach(() => vi.restoreAllMocks());

const one = (sql: string) => env.DB.prepare(sql).first<Record<string, unknown>>();
const directUpload = (body: Record<string, unknown>) => sendJson("POST", "/api/import/direct_uploads", body);

describe("POST /api/import/direct_uploads", () => {
  it("makes a blob for the file, a video unless it says otherwise", async () => {
    const { status } = await directUpload(FILE);

    expect(status).toBe(201);
    expect(
      await one("SELECT filename, content_type, byte_size, checksum, service_name, metadata FROM active_storage_blobs"),
    ).toEqual({
      filename: "Heat (1995).mp4",
      content_type: "video/mp4",
      byte_size: 1234,
      checksum: FILE.checksum,
      service_name: "linode",
      metadata: null,
    });
    expect(bucket.calls).toEqual([]);
  });

  it("keeps the type the client names", async () => {
    await directUpload({ ...FILE, content_type: "image/jpeg" });

    expect(await one("SELECT content_type FROM active_storage_blobs")).toEqual({ content_type: "image/jpeg" });
  });

  it("answers the blob's signed id", async () => {
    const { body } = await directUpload(FILE);

    const blob = (await one("SELECT id FROM active_storage_blobs"))!;
    expect(await verifiedBlobId(env, body.signed_id as string)).toBe(blob.id);
  });

  it("answers an hour-long link that takes the file, and nothing else, with the headers to send", async () => {
    const { body } = await directUpload(FILE);

    const blob = (await one("SELECT key FROM active_storage_blobs"))!;
    const { url, headers } = body.direct_upload as { url: string; headers: Record<string, string> };
    expect(readLink(url)).toMatchObject({
      for: "upload",
      key: blob.key,
      contentType: "video/mp4",
      byteSize: 1234,
      checksum: FILE.checksum,
      lasts: 3600,
    });
    expect(headers).toEqual({ "Content-Type": "video/mp4", "Content-MD5": FILE.checksum });
  });

  it("asks for a file too large for one request to be sent in parts", async () => {
    const { status, body } = await directUpload({ ...FILE, byte_size: "100000001" });

    expect([status, body]).toEqual([422, { error: "a file over 100 MB has to be sent in parts" }]);
    expect(await one("SELECT count(*) AS n FROM active_storage_blobs")).toEqual({ n: 0 });
  });

  it("refuses a blank checksum", async () => {
    const { status, body } = await directUpload({ ...FILE, checksum: "" });

    expect([status, body]).toEqual([422, { error: "Validation failed: Checksum can't be blank" }]);
    expect(await one("SELECT count(*) AS n FROM active_storage_blobs")).toEqual({ n: 0 });
  });

  it("crashes without a file name or a size, which the table needs", async () => {
    expect((await directUpload({ ...FILE, filename: undefined })).status).toBe(500);
    expect((await directUpload({ ...FILE, byte_size: undefined })).status).toBe(500);
    expect(await one("SELECT count(*) AS n FROM active_storage_blobs")).toEqual({ n: 0 });
  });
});
