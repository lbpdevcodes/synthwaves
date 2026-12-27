import { env } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fileUrl, partUrl, uploadUrl } from "../../src/storage/files";
import { testBucket, type TestBucket } from "../support/bucket";

const ORIGIN = "https://library.example";
const BYTES = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
const SONG = { key: "song", filename: "Archangel.mp3", content_type: "audio/mpeg" };
const md5 = (bytes: Uint8Array) => createHash("md5").update(bytes).digest("base64");

let bucket: TestBucket;
beforeEach(async () => {
  bucket = await testBucket();
  await bucket.store("song", BYTES);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const ask = (url: string, headers: Record<string, string> = {}, method = "GET") =>
  exports.default.fetch(url, { method, headers });
const bytesOf = async (response: Response) => [...new Uint8Array(await response.arrayBuffer())];
const later = (seconds: number) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.now() + seconds * 1000);
};

describe("a signed link to a file", () => {
  it("answers the whole file, its size and its type, on the library's own address", async () => {
    const url = await fileUrl(env, ORIGIN, SONG);

    const response = await ask(url);

    expect(new URL(url).origin).toBe(ORIGIN);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("audio/mpeg");
    expect(response.headers.get("content-length")).toBe("10");
    expect(response.headers.get("accept-ranges")).toBe("bytes");
    expect(await bytesOf(response)).toEqual([...BYTES]);
  });

  it.each([
    ["bytes=2-4", "bytes 2-4/10", [2, 3, 4]],
    ["bytes=7-", "bytes 7-9/10", [7, 8, 9]],
    ["bytes=7-99", "bytes 7-9/10", [7, 8, 9]],
    ["bytes=-2", "bytes 8-9/10", [8, 9]],
    ["bytes=-99", "bytes 0-9/10", [...BYTES]],
  ])("answers the part %s asks for, so a player can skip", async (range, contentRange, bytes) => {
    const response = await ask(await fileUrl(env, ORIGIN, SONG), { range });

    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe(contentRange);
    expect(response.headers.get("content-length")).toBe(String(bytes.length));
    expect(await bytesOf(response)).toEqual(bytes);
  });

  it("answers 416 with the size for a part past the end", async () => {
    const response = await ask(await fileUrl(env, ORIGIN, SONG), { range: "bytes=10-" });

    expect([response.status, response.headers.get("content-range")]).toEqual([416, "bytes */10"]);
  });

  it.each(["bytes=4-2", "bytes=-", "bytes=0-1,4-5", "items=0-1"])(
    "answers the whole file for %s, which it can't serve as one part",
    async (range) => {
      expect((await ask(await fileUrl(env, ORIGIN, SONG), { range })).status).toBe(200);
    },
  );

  it("answers HEAD with the size and no body", async () => {
    const response = await ask(await fileUrl(env, ORIGIN, SONG), {}, "HEAD");

    expect([response.status, response.headers.get("content-length")]).toEqual([200, "10"]);
    expect(await response.text()).toBe("");
  });

  it("works for five minutes, or as long as it was made for", async () => {
    const song = await fileUrl(env, ORIGIN, SONG);
    const film = await fileUrl(env, ORIGIN, SONG, { expiresIn: 3600 });

    later(301);

    expect((await ask(song)).status).toBe(403);
    expect((await ask(film)).status).toBe(200);
  });

  it("answers 403 for a link that was changed", async () => {
    const url = await fileUrl(env, ORIGIN, SONG);

    expect((await ask(`${url.slice(0, -1)}${url.endsWith("0") ? "1" : "0"}`)).status).toBe(403);
    expect((await ask(`${ORIGIN}/files/nonsense`)).status).toBe(403);
  });

  it("answers 404 when storage doesn't have the file", async () => {
    expect((await ask(await fileUrl(env, ORIGIN, { ...SONG, key: "gone" }))).status).toBe(404);
  });

  it("shows a picture in place, unless asked for an attachment", async () => {
    const picture = { key: "song", filename: "cover.jpg", content_type: "image/jpeg" };
    const disposition = async (url: string) => (await ask(url)).headers.get("content-disposition");

    expect(await disposition(await fileUrl(env, ORIGIN, picture))).toMatch(/^inline; filename="cover.jpg"/);
    expect(await disposition(await fileUrl(env, ORIGIN, picture, { disposition: "attachment" }))).toMatch(
      /^attachment;/,
    );
  });

  // The files share an address with the app, so one that could run there would act as the visitor.
  it.each(["text/html", "image/svg+xml", null])("never lets a browser run a file of type %s", async (type) => {
    const response = await ask(await fileUrl(env, ORIGIN, { key: "song", filename: "x", content_type: type }));

    expect(response.headers.get("content-type")).toBe("application/octet-stream");
    expect(response.headers.get("content-disposition")).toMatch(/^attachment;/);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("content-security-policy")).toContain("sandbox");
  });
});

const put = (url: string, body: Uint8Array) => exports.default.fetch(url, { method: "PUT", body });

describe("a signed link to upload to", () => {
  const file = { key: "new", contentType: "video/mp4", byteSize: BYTES.length, checksum: md5(BYTES) };

  it("stores the file with its type", async () => {
    const response = await put(await uploadUrl(env, ORIGIN, file), BYTES);

    expect(response.status).toBe(200);
    expect(await bucket.object("new")).toEqual({ bytes: BYTES, type: "video/mp4" });
  });

  it("refuses bytes other than those it was made for", async () => {
    const url = await uploadUrl(env, ORIGIN, file);

    const changed = await put(url, new Uint8Array(BYTES.length));
    const longer = await put(url, new Uint8Array(BYTES.length + 1));

    expect([changed.status, await changed.json()]).toEqual([
      400,
      { error: "the file that arrived doesn't match its checksum" },
    ]);
    expect([longer.status, await longer.json()]).toEqual([400, { error: "11 bytes arrived, not the 10 promised" }]);
    expect(await bucket.object("new")).toBeNull();
  });

  it("stops working after an hour", async () => {
    const url = await uploadUrl(env, ORIGIN, file);

    later(3601);

    expect((await put(url, BYTES)).status).toBe(403);
  });

  it("can't be used to read, nor a link to read be used to upload", async () => {
    await bucket.store("new", BYTES);

    expect((await ask(await uploadUrl(env, ORIGIN, file))).status).toBe(403);
    expect((await put(await fileUrl(env, ORIGIN, SONG), BYTES)).status).toBe(403);
  });

  it("takes one part of an upload, and answers the tag that joins it", async () => {
    const upload = await env.MEDIA.createMultipartUpload("film");
    const part = { key: "film", uploadId: upload.uploadId, number: 1, byteSize: 10, checksum: md5(BYTES) };

    const response = await put(await partUrl(env, ORIGIN, part), BYTES);

    await upload.complete([{ partNumber: 1, etag: response.headers.get("etag")!.replaceAll('"', "") }]);
    expect((await bucket.object("film"))!.bytes).toEqual(BYTES);
  });

  it("refuses a part whose bytes were damaged on the way", async () => {
    const { uploadId } = await env.MEDIA.createMultipartUpload("film");
    const part = { key: "film", uploadId, number: 1, byteSize: 10, checksum: md5(BYTES) };

    expect((await put(await partUrl(env, ORIGIN, part), new Uint8Array(10))).status).toBe(400);
  });
});
