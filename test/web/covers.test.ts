import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBucket } from "../support/bucket";
import { attach, createAlbum, createArtist, createUser, createVideo, resetLibrary } from "../support/library";
import { createVisitor, open, signedIn } from "../support/web";

let listener: number;
let bucket: ReturnType<typeof fakeBucket>;

beforeEach(async () => {
  await resetLibrary();
  listener = await createVisitor();
  bucket = fakeBucket();
});
afterEach(() => vi.restoreAllMocks());

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 1]);

// A stored image attached to the record. Answers its blob's id.
async function picture(recordType: string, recordId: number, name: string, type = "image/jpeg", key = "picture") {
  bucket.objects.set(bucket.pathOf(key), { bytes: JPEG, headers: new Headers() });
  await attach(recordType, recordId, name, { key, filename: "p.jpg", content_type: type });
  return (await env.DB.prepare(`SELECT max(id) AS id FROM active_storage_blobs`).first<number>("id"))!;
}
const albumOf = async (user: number) => createAlbum(user, await createArtist(user, "Burial"), "Untrue");

describe("GET /web/covers/:id", () => {
  it("answers an album's cover itself, which the browser may keep for a year", async () => {
    const cover = await picture("Album", await albumOf(listener), "cover_image");

    const response = await open(`/web/covers/${cover}`, await signedIn());

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/jpeg");
    expect(response.headers.get("cache-control")).toBe("private, max-age=31536000, immutable");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(JPEG);
  });

  it("answers a video's thumbnail", async () => {
    const thumbnail = await picture("Video", await createVideo(listener, "Dune"), "thumbnail");

    expect((await open(`/web/covers/${thumbnail}`, await signedIn())).status).toBe(200);
  });

  it("answers 404 for someone else's cover, asking storage for nothing", async () => {
    const cover = await picture("Album", await albumOf(await createUser("someone@example.com", "x")), "cover_image");

    expect((await open(`/web/covers/${cover}`, await signedIn())).status).toBe(404);
    expect(bucket.requests).toEqual([]);
  });

  it("answers 404 for a file that isn't a picture a browser may show", async () => {
    const cookie = await signedIn();
    const file = await picture("Video", await createVideo(listener, "Dune"), "file", "video/mp4", "film");
    const drawing = await picture("Album", await albumOf(listener), "cover_image", "image/svg+xml", "drawing");

    expect((await open(`/web/covers/${file}`, cookie)).status).toBe(404);
    expect((await open(`/web/covers/${drawing}`, cookie)).status).toBe(404);
  });

  it("answers 502 when storage fails, which no browser keeps", async () => {
    const cover = await picture("Album", await albumOf(listener), "cover_image");
    bucket.failNext(403);

    const response = await open(`/web/covers/${cover}`, await signedIn());

    expect(response.status).toBe(502);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});
