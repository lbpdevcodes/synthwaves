import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../../src/index";
import { attach, createAlbum, createArtist, createTrack, resetLibrary } from "../support/library";
import { fakeBucket } from "../support/bucket";
import { send } from "../support/rest";
import { createListener } from "../support/subsonic";

let listener: number;
let artist: number;
let album: number;
let bucket: ReturnType<typeof fakeBucket>;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
  artist = await createArtist(listener, "Burial");
  album = await createAlbum(listener, artist, "Untrue");
  bucket = fakeBucket();
});

afterEach(() => vi.restoreAllMocks());

const all = async (sql: string) => (await env.DB.prepare(sql).all()).results;
const blobId = async (key: string) =>
  (await env.DB.prepare(`SELECT id FROM active_storage_blobs WHERE key = ?`).bind(key).first<number>("id"))!;

// The Worker's cron handler, as Cloudflare calls it, with the purge flag on or off.
async function sweep(flag: "on" | "off") {
  const pending: Promise<unknown>[] = [];
  const ctx = { waitUntil: (promise: Promise<unknown>) => pending.push(promise), passThroughOnException() {} };
  await worker.scheduled!(
    { cron: "17 * * * *", scheduledTime: Date.now(), noRetry() {} } as ScheduledController,
    { ...env, PURGE_BLOBS: flag },
    ctx as unknown as ExecutionContext,
  );
  await Promise.all(pending);
}

describe("a destroy records the blobs it orphans, and deletes nothing in the bucket", () => {
  it("a track's audio", async () => {
    const track = await createTrack(listener, album, artist, "Archangel");
    await attach("Track", track, "audio_file", { key: "audio", filename: "archangel.mp3" });

    await send("DELETE", `/api/v1/tracks/${track}`);

    expect(await all("SELECT key FROM blob_purges")).toEqual([{ key: "audio" }]);
    expect(await all("SELECT key FROM active_storage_blobs")).toEqual([{ key: "audio" }]);
    expect(bucket.requests).toEqual([]);
  });

  it("an album's cover and its tracks' audio", async () => {
    await attach("Album", album, "cover_image", { key: "cover", filename: "cover.jpg" });
    const track = await createTrack(listener, album, artist, "Archangel");
    await attach("Track", track, "audio_file", { key: "audio", filename: "archangel.mp3" });

    await send("DELETE", `/api/v1/albums/${album}`);

    expect(await all("SELECT key FROM blob_purges ORDER BY key")).toEqual([{ key: "audio" }, { key: "cover" }]);
    expect(bucket.requests).toEqual([]);
  });
});

describe("the purge sweep", () => {
  it("deletes nothing with its flag off", async () => {
    const track = await createTrack(listener, album, artist, "Archangel");
    await attach("Track", track, "audio_file", { key: "audio", filename: "archangel.mp3" });
    await send("DELETE", `/api/v1/tracks/${track}`);

    await sweep("off");

    expect(bucket.requests).toEqual([]);
    expect(await all("SELECT key FROM active_storage_blobs")).toEqual([{ key: "audio" }]);
    expect(await all("SELECT key FROM blob_purges")).toEqual([{ key: "audio" }]);
  });

  it("with its flag on, deletes a recorded blob's object and row", async () => {
    const track = await createTrack(listener, album, artist, "Archangel");
    await attach("Track", track, "audio_file", { key: "audio", filename: "archangel.mp3" });
    await send("DELETE", `/api/v1/tracks/${track}`);

    await sweep("on");

    expect(bucket.requests).toEqual([{ method: "DELETE", path: bucket.pathOf("audio") }]);
    expect(await all("SELECT key FROM active_storage_blobs")).toEqual([]);
    expect(await all("SELECT key FROM blob_purges")).toEqual([]);
  });

  it("deletes the object of a blob whose row already went, as a removed cover's does", async () => {
    await attach("Album", album, "cover_image", { key: "cover", filename: "cover.jpg" });
    await send("DELETE", `/api/v1/albums/${album}/cover`);

    await sweep("on");

    expect(bucket.requests).toEqual([{ method: "DELETE", path: bucket.pathOf("cover") }]);
    expect(await all("SELECT key FROM blob_purges")).toEqual([]);
  });

  it("keeps a recorded blob that an attachment uses again, and drops its record", async () => {
    const track = await createTrack(listener, album, artist, "Archangel");
    await attach("Track", track, "audio_file", { key: "audio", filename: "archangel.mp3" });
    await send("DELETE", `/api/v1/tracks/${track}`);
    const again = await createTrack(listener, album, artist, "Archangel");
    await env.DB.prepare(
      `INSERT INTO active_storage_attachments (name, record_type, record_id, blob_id, created_at)
       VALUES ('audio_file', 'Track', ?, ?, '2026-12-01 00:00:00.000000')`,
    )
      .bind(again, await blobId("audio"))
      .run();

    await sweep("on");

    expect(bucket.requests).toEqual([]);
    expect(await all("SELECT key FROM active_storage_blobs")).toEqual([{ key: "audio" }]);
    expect(await all("SELECT key FROM blob_purges")).toEqual([]);
  });
});
