import { env } from "cloudflare:test";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signedBlobId } from "../../src/storage/blob-redirect";
import { attachAudio, createAlbum, createArtist, createTrack, createUser, resetLibrary } from "../support/library";
import { fakeBucket } from "../support/bucket";
import { send, sendForm, sendJson, sendMultipart } from "../support/rest";
import { createListener } from "../support/subsonic";

const LONG_AGO = "2026-01-01 00:00:00.000000";
const MP3 = new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0, ...new Array(20).fill(0)]);
const NOISE = new TextEncoder().encode("no magic here");

let listener: number;
let bucket: ReturnType<typeof fakeBucket>;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
  bucket = fakeBucket();
});

afterEach(() => vi.restoreAllMocks());

const all = async (sql: string) => (await env.DB.prepare(sql).all()).results;
const one = (sql: string) => env.DB.prepare(sql).first<Record<string, unknown>>();
const count = async (table: string) =>
  (await env.DB.prepare(`SELECT count(*) AS n FROM "${table}"`).first<number>("n"))!;
const form = (fields: Record<string, string | File>) => {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) body.append(key, value);
  return body;
};
const file = (bytes: Uint8Array, name: string, type = "application/octet-stream") => new File([bytes], name, { type });

describe("POST /api/v1/tracks/:id/audio", () => {
  let track: number;
  let artist: number;
  let album: number;

  beforeEach(async () => {
    artist = await createArtist(listener, "Burial");
    album = await createAlbum(listener, artist, "Untrue");
    track = await createTrack(listener, album, artist, "Archangel", {
      download_status: "failed",
      download_error: "HTTP Error 403",
      duration: 238.5,
      bitrate: 128,
      updated_at: LONG_AGO,
    });
  });

  const upload = (fields: Record<string, string | File>, id = track) =>
    sendMultipart("POST", `/api/v1/tracks/${id}/audio`, form(fields));

  it("stores the file, attaches it, and marks the download completed with the file's format and size", async () => {
    const { status, body } = await upload({ audio_file: file(MP3, "Archangel.mp3") });

    const blob = (await one("SELECT * FROM active_storage_blobs"))!;
    expect([status, body.id]).toEqual([200, track]);
    expect(blob).toMatchObject({
      filename: "Archangel.mp3",
      content_type: "audio/mpeg",
      metadata: '{"identified":true,"analyzed":true}',
      byte_size: MP3.length,
      checksum: createHash("md5").update(MP3).digest("base64"),
    });
    expect(await all("SELECT record_type, record_id, name, blob_id FROM active_storage_attachments")).toEqual([
      { record_type: "Track", record_id: track, name: "audio_file", blob_id: blob.id },
    ]);
    expect(bucket.object(blob.key as string)!.bytes).toEqual(MP3);
    expect(await one(`SELECT * FROM tracks WHERE id = ${track}`)).toMatchObject({
      download_status: "completed",
      download_error: null,
      file_format: "mp3",
      file_size: MP3.length,
      duration: 238.5,
      bitrate: 128,
      updated_at: expect.not.stringMatching(LONG_AGO),
    });
  });

  it("names the type from the file's bytes and name, never the type the client declares", async () => {
    await upload({ audio_file: file(NOISE, "Archangel.flac", "audio/mp3") });

    expect((await one("SELECT content_type FROM active_storage_blobs"))!.content_type).toBe("audio/flac");
  });

  it("takes the format from the name's last extension, and none from a name without one", async () => {
    const other = await createTrack(listener, album, artist, "Near Dark");
    await upload({ audio_file: file(NOISE, "Archangel.final.m4a") });
    await upload({ audio_file: file(NOISE, "Near Dark") }, other);

    expect(await all("SELECT file_format FROM tracks ORDER BY id")).toEqual([
      { file_format: "m4a" },
      { file_format: null },
    ]);
  });

  it("leaves a track that already has audio as it is", async () => {
    await attachAudio(track);

    const { status } = await upload({ audio_file: file(MP3, "Archangel.mp3") });

    expect([status, await count("active_storage_blobs"), bucket.requests]).toEqual([200, 1, []]);
    expect(await one(`SELECT download_status, updated_at FROM tracks WHERE id = ${track}`)).toEqual({
      download_status: "failed",
      updated_at: LONG_AGO,
    });
  });

  it("answers 422 without a file", async () => {
    const required = { status: 422, body: { error: "audio_file is required" } };

    expect(await send("POST", `/api/v1/tracks/${track}/audio`)).toMatchObject(required);
    expect(await sendForm("POST", `/api/v1/tracks/${track}/audio`, [["audio_file", ""]])).toMatchObject(required);
  });

  it("crashes on a value that isn't a file, as Rails does", async () => {
    expect((await sendForm("POST", `/api/v1/tracks/${track}/audio`, [["audio_file", "x"]])).status).toBe(500);
  });

  it("answers 404 for another user's track before looking for a file", async () => {
    const stranger = await createUser("stranger@example.com", "secret");
    const kode9 = await createArtist(stranger, "Kode9");
    const theirs = await createTrack(stranger, await createAlbum(stranger, kode9, "Memories"), kode9, "Theirs");

    expect(await send("POST", `/api/v1/tracks/${theirs}/audio`)).toMatchObject({
      status: 404,
      body: { error: "Not found" },
    });
  });
});

describe("POST /api/v1/tracks with an audio_file", () => {
  const upload = (fields: Record<string, string | File>) => sendMultipart("POST", "/api/v1/tracks", form(fields));

  it("files the upload as a track titled by its name, under an Unknown Artist and Unknown Album made for it", async () => {
    const { status, body } = await upload({ audio_file: file(MP3, "Night Bus.mp3") });

    const artist = (await one("SELECT * FROM artists"))!;
    const album = (await one("SELECT * FROM albums"))!;
    const blob = (await one("SELECT * FROM active_storage_blobs"))!;
    expect([artist.name, artist.user_id]).toEqual(["Unknown Artist", listener]);
    expect(album).toMatchObject({
      title: "Unknown Album",
      artist_id: artist.id,
      user_id: listener,
      year: null,
      genre: null,
    });
    expect(await one("SELECT * FROM tracks")).toMatchObject({
      id: body.id,
      title: "Night Bus",
      user_id: listener,
      artist_id: artist.id,
      album_id: album.id,
      track_number: null,
      disc_number: 1,
      duration: null,
      bitrate: null,
      file_format: "mp3",
      file_size: MP3.length,
    });
    expect(await all("SELECT record_type, record_id, name, blob_id FROM active_storage_attachments")).toEqual([
      { record_type: "Track", record_id: body.id, name: "audio_file", blob_id: blob.id },
    ]);
    expect([blob.content_type, bucket.object(blob.key as string)!.bytes]).toEqual(["audio/mpeg", MP3]);
    expect(await all("SELECT track_title, artist_name, album_title FROM tracks_search")).toEqual([
      { track_title: "Night Bus", artist_name: "Unknown Artist", album_title: "Unknown Album" },
    ]);
    expect([status, body.title]).toEqual([201, "Night Bus"]);
  });

  it("files it under the user's own Unknown Artist and Unknown Album when they exist", async () => {
    const artist = await createArtist(listener, "Unknown Artist");
    const album = await createAlbum(listener, artist, "Unknown Album");

    await upload({ audio_file: file(MP3, "Night Bus.mp3") });

    expect(await one("SELECT artist_id, album_id FROM tracks")).toEqual({ artist_id: artist, album_id: album });
    expect([await count("artists"), await count("albums")]).toEqual([1, 1]);
  });

  it("keeps the type the client declares when the bytes say nothing", async () => {
    await upload({ audio_file: file(NOISE, "Night Bus.mp3", "audio/mp3") });

    expect((await one("SELECT content_type FROM active_storage_blobs"))!.content_type).toBe("audio/mp3");
  });

  it("answers 422 for a name that leaves no title, keeping the artist and album it made and storing nothing", async () => {
    const { status, body } = await upload({ audio_file: file(MP3, ".mp3") });

    expect([status, body]).toEqual([422, { errors: ["Title can't be blank"] }]);
    expect([await count("artists"), await count("albums"), await count("tracks")]).toEqual([1, 1, 0]);
    expect([await count("active_storage_blobs"), bucket.requests]).toEqual([0, []]);
  });

  it("takes the upload before track params", async () => {
    await upload({ audio_file: file(MP3, "Night Bus.mp3"), "track[title]": "Ignored" });

    expect(await all("SELECT title FROM tracks")).toEqual([{ title: "Night Bus" }]);
  });

  it("crashes on an audio_file that isn't a file, as Rails does", async () => {
    expect((await sendForm("POST", "/api/v1/tracks", [["audio_file", "x"]])).status).toBe(500);
  });
});

describe("POST /api/v1/tracks with a signed_blob_id", () => {
  let blob: number;

  beforeEach(async () => {
    blob = (await env.DB.prepare(
      `INSERT INTO active_storage_blobs (key, filename, content_type, metadata, service_name, byte_size, checksum, created_at)
       VALUES ('direct', 'Archangel.flac', 'audio/flac', '{"identified":true}', 'linode', 1234, 'sum', ?) RETURNING id`,
    )
      .bind(LONG_AGO)
      .first<number>("id"))!;
  });

  const post = async (body: Record<string, unknown>) =>
    sendJson("POST", "/api/v1/tracks", { signed_blob_id: await signedBlobId(env, blob), ...body });

  it("files the direct upload as a track with the details given, attaching the blob as it is", async () => {
    const artist = await createArtist(listener, "Burial");
    const album = await createAlbum(listener, artist, "Untrue");

    const { status, body } = await post({
      title: "Archangel (Edit)",
      artist_name: "Burial",
      album_title: "Untrue",
      track_number: "2",
      disc_number: "1",
      duration: "238.5",
      bitrate: "900",
      file_format: "flac",
    });

    expect(await one("SELECT * FROM tracks")).toMatchObject({
      id: body.id,
      title: "Archangel (Edit)",
      artist_id: artist,
      album_id: album,
      track_number: 2,
      disc_number: 1,
      duration: 238.5,
      bitrate: 900,
      file_format: "flac",
      file_size: 1234,
    });
    expect(await all("SELECT record_type, record_id, name, blob_id FROM active_storage_attachments")).toEqual([
      { record_type: "Track", record_id: body.id, name: "audio_file", blob_id: blob },
    ]);
    expect([await count("active_storage_blobs"), bucket.requests]).toEqual([1, []]);
    expect(await all("SELECT track_title FROM tracks_search")).toEqual([{ track_title: "Archangel (Edit)" }]);
    expect(status).toBe(201);
  });

  it("titles the track by the blob's file name and makes the artist and album with the year and genre", async () => {
    await post({ artist_name: "Kode9", album_title: "Memories", year: "2015 remaster", genre: "dubstep" });

    expect(await one("SELECT title, disc_number, track_number, duration FROM tracks")).toEqual({
      title: "Archangel",
      disc_number: 1,
      track_number: null,
      duration: null,
    });
    expect(
      await one("SELECT a.title, a.year, a.genre, r.name FROM albums a JOIN artists r ON r.id = a.artist_id"),
    ).toEqual({
      title: "Memories",
      year: 2015,
      genre: "dubstep",
      name: "Kode9",
    });
  });

  it("casts the numbers as Ruby's to_i and to_f do", async () => {
    await post({ disc_number: "", track_number: "3rd", duration: "abc", bitrate: 320.9 });

    expect(await one("SELECT disc_number, track_number, duration, bitrate FROM tracks")).toEqual({
      disc_number: 0,
      track_number: 3,
      duration: 0,
      bitrate: 320,
    });
  });

  it("crashes on a signed id this Worker didn't sign, and answers 404 for a blob that is gone", async () => {
    expect((await sendJson("POST", "/api/v1/tracks", { signed_blob_id: "bogus" })).status).toBe(500);

    await env.DB.prepare("DELETE FROM active_storage_blobs").run();
    expect((await post({})).status).toBe(404);
    expect(await count("tracks")).toBe(0);
  });
});

// Rails' attach reads an unidentified blob's first 4 KB to name its type (Blob#identify_without_saving).
describe("POST /api/v1/tracks with a direct upload not yet identified", () => {
  const FLAC = new Uint8Array([0x66, 0x4c, 0x61, 0x43, 0, 0, 0, 0x22, 1, 2]);
  let fresh: number;

  beforeEach(async () => {
    fresh = (await env.DB.prepare(
      `INSERT INTO active_storage_blobs (key, filename, content_type, metadata, service_name, byte_size, checksum, created_at)
       VALUES ('fresh', 'Side B.flac', 'video/mp4', NULL, 'linode', ?, 'sum', ?) RETURNING id`,
    )
      .bind(FLAC.length, LONG_AGO)
      .first<number>("id"))!;
  });

  const post = async () => sendJson("POST", "/api/v1/tracks", { signed_blob_id: await signedBlobId(env, fresh) });

  it("names the blob's type from its file", async () => {
    bucket.objects.set(bucket.pathOf("fresh"), { bytes: FLAC, headers: new Headers() });

    const { status } = await post();

    expect(status).toBe(201);
    expect(await one(`SELECT content_type, metadata FROM active_storage_blobs WHERE id = ${fresh}`)).toEqual({
      content_type: "audio/flac",
      metadata: '{"identified":true}',
    });
  });

  it("answers 503 when the file never reached storage", async () => {
    const { status, body } = await post();

    expect([status, body]).toEqual([503, { error: "Upload failed: ActiveStorage::FileNotFoundError" }]);
    expect(await count("tracks")).toBe(0);
  });
});
