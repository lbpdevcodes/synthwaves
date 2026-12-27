import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signedBlobId } from "../../src/storage/blob-redirect";
import {
  addToPlaylist,
  attach,
  attachAudio,
  createAlbum,
  createArtist,
  createPlaylist,
  createTrack,
  resetLibrary,
} from "../support/library";
import { fakeBucket } from "../support/bucket";
import { sendJson, sendMultipart } from "../support/rest";
import { createListener } from "../support/subsonic";

const LONG_AGO = "2026-01-01 00:00:00.000000";
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1]);

let listener: number;
let bucket: ReturnType<typeof fakeBucket>;
let blob: number;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
  bucket = fakeBucket();
  blob = (await env.DB.prepare(
    `INSERT INTO active_storage_blobs (key, filename, content_type, metadata, service_name, byte_size, checksum, created_at)
     VALUES ('direct', 'Archangel.flac', 'audio/flac', '{"identified":true}', 'linode', 1234, 'sum', ?) RETURNING id`,
  )
    .bind(LONG_AGO)
    .first<number>("id"))!;
});

afterEach(() => vi.restoreAllMocks());

const all = async (sql: string) => (await env.DB.prepare(sql).all()).results;
const one = (sql: string) => env.DB.prepare(sql).first<Record<string, unknown>>();
const post = async (body: Record<string, unknown>) =>
  sendJson("POST", "/api/import/tracks", { signed_blob_id: await signedBlobId(env, blob), ...body });
const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

describe("POST /api/import/tracks", () => {
  it("asks for a file or a signed blob", async () => {
    const { status, body } = await sendJson("POST", "/api/import/tracks", { title: "x" });

    expect([status, body]).toEqual([422, { error: "audio_file or signed_blob_id is required" }]);
  });

  it("files a direct upload with the details given, and answers what it made", async () => {
    const { status, body } = await post({
      title: "Archangel",
      artist: "Burial",
      album: "Untrue",
      year: "2007",
      genre: "dubstep",
      track_number: "2",
      disc_number: "1",
      duration: "238.5",
      bitrate: "900",
      file_format: "flac",
    });

    const track = (await one("SELECT * FROM tracks"))!;
    expect([status, body]).toEqual([
      201,
      { id: track.id, title: "Archangel", artist: "Burial", album: "Untrue", created: true },
    ]);
    expect(track).toMatchObject({ track_number: 2, disc_number: 1, duration: 238.5, bitrate: 900, file_size: 1234 });
    expect(await one("SELECT title, year, genre FROM albums")).toEqual({
      title: "Untrue",
      year: 2007,
      genre: "dubstep",
    });
    expect(await all("SELECT record_type, record_id, name, blob_id FROM active_storage_attachments")).toEqual([
      { record_type: "Track", record_id: track.id, name: "audio_file", blob_id: blob },
    ]);
    expect(await all("SELECT track_title FROM tracks_search")).toEqual([{ track_title: "Archangel" }]);
  });

  it("titles a track by the blob's file name, under Unknown Artist and Unknown Album, on disc 1", async () => {
    const { body } = await post({});

    expect(body).toMatchObject({ title: "Archangel", artist: "Unknown Artist", album: "Unknown Album" });
    expect(await one("SELECT disc_number, track_number FROM tracks")).toEqual({ disc_number: 1, track_number: null });
  });

  it("refuses a blank title", async () => {
    const { status, body } = await post({ title: "" });

    expect([status, body]).toEqual([422, { error: "Title can't be blank" }]);
  });

  it("answers the track it already has, with its audio, as not created", async () => {
    const burial = await createArtist(listener, "Burial");
    const untrue = await createAlbum(listener, burial, "Untrue");
    const existing = await createTrack(listener, untrue, burial, "Archangel", { track_number: 2 });
    await attachAudio(existing);

    const { status, body } = await post({ title: "Archangel", artist: "Burial", album: "Untrue", track_number: "2" });

    expect([status, body]).toEqual([
      200,
      { id: existing, title: "Archangel", artist: "Burial", album: "Untrue", created: false },
    ]);
    expect(await all("SELECT id FROM tracks")).toEqual([{ id: existing }]);
  });

  it("replaces a matching track that has no audio, and what pointed at it", async () => {
    const burial = await createArtist(listener, "Burial");
    const untrue = await createAlbum(listener, burial, "Untrue");
    const existing = await createTrack(listener, untrue, burial, "Archangel");
    const playlist = await createPlaylist(listener, "Night");
    await addToPlaylist(playlist, existing, 1);

    const { status, body } = await post({ title: "Archangel", artist: "Burial", album: "Untrue" });

    expect(status).toBe(201);
    expect(await all("SELECT id FROM tracks")).toEqual([{ id: body.id }]);
    expect(body.id).not.toBe(existing);
    expect(await all("SELECT playlist_tracks_count FROM playlists")).toEqual([{ playlist_tracks_count: 0 }]);
  });

  it("gives the album the cover sent with the track when it has none", async () => {
    await post({ album: "Untrue", cover_art: base64(JPEG), cover_art_mime_type: "image/jpeg" });

    const album = (await one("SELECT id FROM albums"))!;
    expect(await one("SELECT filename, content_type FROM active_storage_blobs WHERE key != 'direct'")).toEqual({
      filename: "cover.jpg",
      content_type: "image/jpeg",
    });
    expect(
      await all("SELECT record_type, record_id FROM active_storage_attachments WHERE name = 'cover_image'"),
    ).toEqual([{ record_type: "Album", record_id: album.id }]);
    expect(bucket.objects.size).toBe(1);
  });

  it("keeps an album's own cover", async () => {
    const artist = await createArtist(listener, "Unknown Artist");
    const album = await createAlbum(listener, artist, "Unknown Album");
    await attach("Album", album, "cover_image", { key: "own", filename: "own.jpg" });

    const { status } = await post({ cover_art: base64(JPEG), cover_art_mime_type: "image/jpeg" });

    expect(status).toBe(201);
    expect(await all("SELECT key FROM active_storage_blobs WHERE key != 'direct'")).toEqual([{ key: "own" }]);
  });

  it("ignores a cover without its type", async () => {
    const { status } = await post({ cover_art: base64(JPEG) });

    expect(status).toBe(201);
    expect(await all("SELECT id FROM active_storage_attachments WHERE name = 'cover_image'")).toEqual([]);
  });

  it("crashes on a signed id this Worker didn't sign", async () => {
    expect((await sendJson("POST", "/api/import/tracks", { signed_blob_id: "bogus" })).status).toBe(500);
  });

  it("files an uploaded file by its name, untagged, storing it", async () => {
    const form = new FormData();
    form.append("audio_file", new File([new Uint8Array([1, 2, 3])], "Side A.ogg", { type: "audio/ogg" }));

    const { status, body } = await sendMultipart("POST", "/api/import/tracks", form);

    expect([status, body]).toMatchObject([
      201,
      { title: "Side A", artist: "Unknown Artist", album: "Unknown Album", created: true },
    ]);
    expect(await one("SELECT file_format, file_size FROM tracks")).toEqual({ file_format: "ogg", file_size: 3 });
    expect(bucket.objects.size).toBe(1);
  });

  it("answers 500 and files nothing when storage refuses the file", async () => {
    bucket.failNext(403, "AccessDenied", "Access Denied");
    const form = new FormData();
    form.append("audio_file", new File([new Uint8Array([1, 2, 3])], "Side A.ogg"));

    const { status } = await sendMultipart("POST", "/api/import/tracks", form);

    expect(status).toBe(500);
    expect(await all("SELECT id FROM tracks")).toEqual([]);
  });
});

// A direct upload's blob comes with no metadata. Attaching it, Rails reads the file's first 4 KB from
// storage to name its type (Blob#identify_without_saving).
describe("POST /api/import/tracks with a direct upload not yet identified", () => {
  const FLAC = new Uint8Array([0x66, 0x4c, 0x61, 0x43, 0, 0, 0, 0x22, ...new Array(5000).fill(1)]);
  let unidentified: number;

  beforeEach(async () => {
    unidentified = (await env.DB.prepare(
      `INSERT INTO active_storage_blobs (key, filename, content_type, metadata, service_name, byte_size, checksum, created_at)
       VALUES ('fresh', 'Side B.flac', 'video/mp4', NULL, 'linode', ?, 'sum', ?) RETURNING id`,
    )
      .bind(FLAC.length, LONG_AGO)
      .first<number>("id"))!;
  });

  const postFresh = async (body: Record<string, unknown> = {}) =>
    sendJson("POST", "/api/import/tracks", { signed_blob_id: await signedBlobId(env, unidentified), ...body });

  it("names the blob's type from the first 4 KB of its file", async () => {
    bucket.objects.set(bucket.pathOf("fresh"), { bytes: FLAC, headers: new Headers() });

    const { status } = await postFresh();

    expect(status).toBe(201);
    expect(await one(`SELECT content_type, metadata FROM active_storage_blobs WHERE id = ${unidentified}`)).toEqual({
      content_type: "audio/flac",
      metadata: '{"identified":true}',
    });
  });

  it("answers 503 when the file never reached storage, filing no track", async () => {
    const { status, body } = await postFresh({ artist: "Burial" });

    expect([status, body]).toEqual([503, { error: "Upload failed: ActiveStorage::FileNotFoundError" }]);
    expect(await all("SELECT id FROM tracks")).toEqual([]);
    expect(await all("SELECT name FROM artists")).toEqual([{ name: "Burial" }]);
  });

  it("leaves the blob unidentified when the track doesn't save", async () => {
    bucket.objects.set(bucket.pathOf("fresh"), { bytes: FLAC, headers: new Headers() });

    const { status } = await postFresh({ title: "" });

    expect(status).toBe(422);
    expect(await one(`SELECT metadata FROM active_storage_blobs WHERE id = ${unidentified}`)).toEqual({
      metadata: null,
    });
  });
});
