import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signedBlobId } from "../../src/storage/blob-redirect";
import { createFolder, resetLibrary } from "../support/library";
import { testBucket, type TestBucket } from "../support/bucket";
import { sendJson } from "../support/rest";
import { createListener } from "../support/subsonic";

const LONG_AGO = "2026-01-01 00:00:00.000000";
const MP4 = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0]);
const PLAYABLE = {
  duration: 7200.5,
  width: 1920,
  height: 1080,
  video_codec: "h264",
  audio_codec: "aac",
  audio_channels: 2,
  bitrate: 5000,
  container: "mov,mp4,m4a,3gp,3g2,mj2",
};

let listener: number;
let bucket: TestBucket;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
  bucket = await testBucket();
});

afterEach(() => vi.restoreAllMocks());

const all = async (sql: string) => (await env.DB.prepare(sql).all()).results;
const one = (sql: string) => env.DB.prepare(sql).first<Record<string, unknown>>();

// A blob a direct upload made, its file in storage.
async function uploaded(filename: string, bytes = MP4): Promise<string> {
  const key = `key-${filename}`;
  const id = (await env.DB.prepare(
    `INSERT INTO active_storage_blobs (key, filename, content_type, metadata, service_name, byte_size, checksum, created_at)
     VALUES (?, ?, 'video/mp4', NULL, 'linode', ?, 'sum', ?) RETURNING id`,
  )
    .bind(key, filename, bytes.length, LONG_AGO)
    .first<number>("id"))!;
  await bucket.store(key, bytes);
  return signedBlobId(env, id);
}

const importVideo = async (filename: string, body: Record<string, unknown> = {}) =>
  sendJson("POST", "/api/import/videos", { signed_blob_id: await uploaded(filename), ...body });

describe("POST /api/import/videos", () => {
  it("answers JSON as Rails renders it, a filed video and a refusal alike", async () => {
    const answers = [
      await importVideo("Heat.mkv"),
      await sendJson("POST", "/api/import/videos", { signed_blob_id: "x" }),
    ];

    expect(answers.map((answer) => answer.type)).toEqual(Array(2).fill("application/json; charset=utf-8"));
  });

  it("files the upload as a processing video and answers it", async () => {
    const { status, body } = await importVideo("Heat.mp4", { title: "Heat" });

    const video = (await one("SELECT * FROM videos"))!;
    expect([status, body]).toEqual([201, { id: video.id, title: "Heat", folder: null, status: "processing" }]);
    expect(video).toMatchObject({ user_id: listener, file_format: "mp4", file_size: MP4.length, animated: 0 });
    expect(await all("SELECT record_type, name FROM active_storage_attachments")).toEqual([
      { record_type: "Video", name: "file" },
    ]);
  });

  it("titles a video by its file's name, and reads a movie's year from it", async () => {
    await importVideo("Heat.1995.1080p.BluRay.mkv");

    expect(await one("SELECT title, video_type, year, file_format FROM videos")).toEqual({
      title: "Heat.1995.1080p.BluRay",
      video_type: "movie",
      year: 1995,
      file_format: "mkv",
    });
  });

  it("files a numbered episode as TV, keeping what it is sent", async () => {
    await importVideo("s01e02.mkv", { title: "Pilot", season_number: 1, episode_number: 2, year: 2002 });

    expect(await one("SELECT season_number, episode_number, video_type, year FROM videos")).toEqual({
      season_number: 1,
      episode_number: 2,
      video_type: "tv",
      year: 2002,
    });
  });

  it("files genres as shared genre tags, and takes animated as a flag", async () => {
    await importVideo("Shrek.mp4", { genres: ["Comedy", "animated", " family "] });

    const video = (await one("SELECT id, animated FROM videos"))!;
    expect(video.animated).toBe(1);
    expect(
      await all(
        `SELECT t.name, t.tag_type, g.user_id FROM taggings g JOIN tags t ON t.id = g.tag_id
         WHERE g.taggable_type = 'Video' AND g.taggable_id = ${video.id} ORDER BY t.name`,
      ),
    ).toEqual([
      { name: "comedy", tag_type: "genre", user_id: listener },
      { name: "family", tag_type: "genre", user_id: listener },
    ]);
  });

  it("files it in the one folder with that name, however deep", async () => {
    const tv = await createFolder(listener, "TV");
    const wire = await createFolder(listener, "The Wire", { parent_id: tv });

    const { body } = await importVideo("s01e01.mkv", { folder_name: "The Wire" });

    expect(body.folder).toBe("The Wire");
    expect(await one("SELECT folder_id FROM videos")).toEqual({ folder_id: wire });
  });

  it("makes a top-level folder for a name it doesn't have", async () => {
    await importVideo("s01e01.mkv", { folder_name: "Deadwood" });

    expect(await all("SELECT name, parent_id FROM folders")).toEqual([{ name: "Deadwood", parent_id: null }]);
  });

  it("refuses a folder name several folders share, naming each by its path", async () => {
    const a = await createFolder(listener, "A");
    const b = await createFolder(listener, "B");
    await createFolder(listener, "Season 1", { parent_id: b });
    await createFolder(listener, "Season 1", { parent_id: a });

    const { status, body } = await importVideo("s01e01.mkv", { folder_name: "Season 1" });

    expect([status, body]).toEqual([
      422,
      { error: "Several folders are named Season 1: A › Season 1 and B › Season 1" },
    ]);
    expect(await all("SELECT id FROM videos")).toEqual([]);
  });

  it("files a video ready, with its details and thumbnail, when nothing would convert it", async () => {
    const thumbnail = await uploaded("thumb.jpg", new Uint8Array([0xff, 0xd8, 0xff, 0xe0]));

    const { body } = await importVideo("Heat.mp4", { details: PLAYABLE, thumbnail_signed_blob_id: thumbnail });

    expect(body.status).toBe("ready");
    expect(
      await one(
        "SELECT status, duration, width, height, video_codec, audio_codec, audio_channels, bitrate FROM videos",
      ),
    ).toEqual({
      status: "ready",
      duration: 7200.5,
      width: 1920,
      height: 1080,
      video_codec: "h264",
      audio_codec: "aac",
      audio_channels: 2,
      bitrate: 5000,
    });
    expect(await all("SELECT name FROM active_storage_attachments ORDER BY name")).toEqual([
      { name: "file" },
      { name: "thumbnail" },
    ]);
  });

  it("leaves a video the server would convert processing, without its details or thumbnail", async () => {
    const thumbnail = await uploaded("thumb.jpg", new Uint8Array([0xff, 0xd8, 0xff, 0xe0]));

    const { body } = await importVideo("Heat.mkv", {
      details: { ...PLAYABLE, audio_channels: 6 },
      thumbnail_signed_blob_id: thumbnail,
    });

    expect(body.status).toBe("processing");
    expect(await one("SELECT duration FROM videos")).toEqual({ duration: null });
    expect(await all("SELECT name FROM active_storage_attachments")).toEqual([{ name: "file" }]);
  });

  it("leaves a 10-bit H.264 video processing, which an Apple TV shows no picture of", async () => {
    const thumbnail = await uploaded("thumb.jpg", new Uint8Array([0xff, 0xd8, 0xff, 0xe0]));

    const { body } = await importVideo("Heat.mp4", {
      details: { ...PLAYABLE, pixel_format: "yuv420p10le" },
      thumbnail_signed_blob_id: thumbnail,
    });

    expect(body.status).toBe("processing");
  });

  it("refuses a signed id this Worker didn't sign", async () => {
    const { status, body } = await sendJson("POST", "/api/import/videos", { signed_blob_id: "bogus" });

    expect([status, body]).toEqual([422, { error: "Invalid signed blob ID" }]);
  });

  it("refuses a year no video can have", async () => {
    const { status, body } = await importVideo("Heat.mp4", { year: 1700 });

    expect([status, body]).toEqual([422, { error: "Validation failed: Year must be greater than or equal to 1888" }]);
  });
});
