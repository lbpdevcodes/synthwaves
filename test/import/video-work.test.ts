import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signedBlobId } from "../../src/storage/blob-redirect";
import { resetLibrary } from "../support/library";
import { testBucket } from "../support/bucket";
import { sendJson } from "../support/rest";
import { createListener } from "../support/subsonic";

const LONG_AGO = "2026-01-01 00:00:00.000000";

let video: number;
let work: number;
let source: number;

async function blob(key: string, filename: string, contentType: string, byteSize: number) {
  return (await env.DB.prepare(
    `INSERT INTO active_storage_blobs (key, filename, content_type, metadata, service_name, byte_size, checksum, created_at)
     VALUES (?, ?, ?, '{"identified":true}', 'linode', ?, 'sum', ?) RETURNING id`,
  )
    .bind(key, filename, contentType, byteSize, LONG_AGO)
    .first<number>("id"))!;
}

afterEach(() => vi.restoreAllMocks());

beforeEach(async () => {
  await resetLibrary();
  await createListener();
  const bucket = await testBucket();
  source = await blob("movie", "Heat.mkv", "video/x-matroska", 4000);
  await bucket.store("movie", new Uint8Array([0x1a, 0x45, 0xdf, 0xa3]));
  const { body } = await sendJson("POST", "/api/import/videos", {
    signed_blob_id: await signedBlobId(env, source),
    title: "Heat",
  });
  video = (body as { id: number }).id;
  await env.DB.prepare(`UPDATE videos SET file_format = 'mkv', file_size = 4000, width = 1920 WHERE id = ?`)
    .bind(video)
    .run();
  work = (await env.DB.prepare(`SELECT id FROM pending_work WHERE kind = 'convert_video'`).first<number>("id"))!;
});

const DETAILS = {
  duration: 6120.5,
  width: 1280,
  height: 536,
  video_codec: "h264",
  audio_codec: "aac",
  audio_channels: 2,
  bitrate: 2400,
  container: "mov,mp4,m4a,3gp,3g2,mj2",
};
const videoRow = () => env.DB.prepare(`SELECT * FROM videos WHERE id = ?`).bind(video).first<Record<string, unknown>>();
const attached = (name: string) =>
  env.DB.prepare(
    `SELECT blob_id FROM active_storage_attachments WHERE record_type = 'Video' AND record_id = ? AND name = ?`,
  )
    .bind(video, name)
    .all<{ blob_id: number }>();
const report = (body: Record<string, unknown>) => sendJson("POST", `/api/import/work/${work}`, body);

describe("a convert_video result", () => {
  it("is listed with the video and its file", async () => {
    const { body } = await sendJson("GET", "/api/import/work");

    expect((body as { work: unknown[] }).work).toEqual([
      expect.objectContaining({
        kind: "convert_video",
        video_id: video,
        file: expect.objectContaining({ filename: "Heat.mkv", byte_size: 4000 }),
      }),
    ]);
  });

  it("files the MP4 and its thumbnail, and the video is ready, as VideoConversionJob leaves it", async () => {
    const mp4 = await blob("converted", "Heat.mp4", "video/mp4", 3000);
    const thumbnail = await blob("thumb", "thumbnail.jpg", "image/jpeg", 50);

    const { status } = await report({
      signed_blob_id: await signedBlobId(env, mp4),
      thumbnail_signed_blob_id: await signedBlobId(env, thumbnail),
      details: DETAILS,
    });

    expect(status).toBe(200);
    expect(await videoRow()).toMatchObject({
      status: "ready",
      file_format: "mp4",
      file_size: 3000,
      duration: 6120.5,
      width: 1280,
      height: 536,
      video_codec: "h264",
      audio_codec: "aac",
      audio_channels: 2,
      bitrate: 2400,
    });
    expect([(await attached("file")).results, (await attached("thumbnail")).results]).toEqual([
      [{ blob_id: mp4 }],
      [{ blob_id: thumbnail }],
    ]);
    expect((await env.DB.prepare(`SELECT blob_id FROM blob_purges`).all()).results).toEqual([{ blob_id: source }]);
    expect(await env.DB.prepare(`SELECT count(*) AS n FROM pending_work`).first("n")).toBe(0);
  });

  it("keeps a file that plays as it is, and the video's own details where the file gives none", async () => {
    const thumbnail = await blob("thumb", "thumbnail.jpg", "image/jpeg", 50);

    await report({
      thumbnail_signed_blob_id: await signedBlobId(env, thumbnail),
      details: { ...DETAILS, width: null },
    });

    expect(await videoRow()).toMatchObject({ status: "ready", file_format: "mkv", file_size: 4000, width: 1920 });
    expect((await attached("file")).results).toEqual([{ blob_id: source }]);
    expect(await env.DB.prepare(`SELECT count(*) AS n FROM blob_purges`).first("n")).toBe(0);
  });

  it("marks the video failed, with the error, when the conversion fails", async () => {
    await sendJson("POST", `/api/import/work/${work}/failure`, { error: "ffmpeg video conversion failed" });

    expect(await videoRow()).toMatchObject({ status: "failed", error_message: "ffmpeg video conversion failed" });
  });
});
