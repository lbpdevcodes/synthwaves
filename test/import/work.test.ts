import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signedBlobId } from "../../src/storage/blob-redirect";
import { createAlbum, createArtist, createTrack, resetLibrary } from "../support/library";
import { fakeBucket } from "../support/bucket";
import { callTool, createMcpKey } from "../support/mcp";
import { sendJson, sendMultipart } from "../support/rest";
import { createListener } from "../support/subsonic";

const LONG_AGO = "2026-01-01 00:00:00.000000";

let listener: number;
let bucket: ReturnType<typeof fakeBucket>;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
  bucket = fakeBucket();
});

afterEach(() => vi.restoreAllMocks());

// The Mac worker's work: MusicBrainz's is the Worker's own (test/enrichment).
const pending = async () =>
  (
    await env.DB.prepare(
      `SELECT kind, record_type, record_id, details FROM pending_work WHERE kind <> 'musicbrainz' ORDER BY id`,
    ).all<{
      kind: string;
      record_type: string;
      record_id: number;
      details: string | null;
    }>()
  ).results.map((row) => ({ ...row, details: row.details === null ? null : JSON.parse(row.details) }));

const lastTrack = async () => (await env.DB.prepare(`SELECT max(id) AS id FROM tracks`).first<number>("id"))!;

const audio = (name: string) => {
  const form = new FormData();
  form.append("audio_file", new File([new Uint8Array([1, 2, 3, 4])], name));
  return form;
};

async function directBlob(filename: string) {
  const id = (await env.DB.prepare(
    `INSERT INTO active_storage_blobs (key, filename, content_type, metadata, service_name, byte_size, checksum, created_at)
     VALUES ('direct', ?, 'audio/flac', '{"identified":true}', 'linode', 4, 'sum', ?) RETURNING id`,
  )
    .bind(filename, LONG_AGO)
    .first<number>("id"))!;
  return signedBlobId(env, id);
}

describe("what the Worker leaves for the Mac worker", () => {
  it("an app's upload waits for its tags, then its loudness", async () => {
    await sendMultipart("POST", "/api/v1/tracks", audio("Archangel.mp3"));
    const track = await lastTrack();

    expect(await pending()).toEqual([
      { kind: "tags", record_type: "Track", record_id: track, details: { given: {}, cover: false } },
      { kind: "loudness", record_type: "Track", record_id: track, details: null },
    ]);
  });

  it("an upload in a format AudioConversionJob converts waits for conversion, not loudness", async () => {
    await sendMultipart("POST", "/api/v1/tracks", audio("Archangel.wav"));

    expect((await pending()).map((work) => work.kind)).toEqual(["tags", "convert_audio"]);
  });

  it("a direct upload filed with the CLI's tags waits for loudness alone", async () => {
    await sendJson("POST", "/api/import/tracks", {
      signed_blob_id: await directBlob("Archangel.flac"),
      title: "Archangel",
      file_format: "flac",
    });

    expect((await pending()).map((work) => work.kind)).toEqual(["loudness"]);
  });

  it("an import upload's tags give the album a cover", async () => {
    await sendMultipart("POST", "/api/import/tracks", audio("Archangel.ogg"));

    expect((await pending()).map(({ kind, details }) => [kind, details])).toEqual([
      ["tags", { given: {}, cover: true }],
      ["convert_audio", null],
    ]);
  });

  it("an agent's upload keeps what the agent gave over the tags", async () => {
    await createMcpKey(listener);

    await callTool("upload_track", {
      filename: "Archangel.mp3",
      audio_base64: btoa("ID3 not really audio"),
      title: "Archangel (Live)",
      artist_name: "Burial",
      track_number: 2,
    });

    expect((await pending())[0]).toMatchObject({
      kind: "tags",
      details: { given: { title: "Archangel (Live)", artist_name: "Burial", track_number: 2 }, cover: false },
    });
  });

  it("audio attached to a track waits for its duration and bitrate, and nothing else", async () => {
    const artist = await createArtist(listener, "Burial");
    const track = await createTrack(listener, await createAlbum(listener, artist, "Untrue"), artist, "Archangel");

    await sendMultipart("POST", `/api/v1/tracks/${track}/audio`, audio("Archangel.m4a"));

    expect(await pending()).toEqual([{ kind: "audio_details", record_type: "Track", record_id: track, details: null }]);
  });

  it("a video filed processing waits for conversion", async () => {
    const id = (await env.DB.prepare(
      `INSERT INTO active_storage_blobs (key, filename, content_type, metadata, service_name, byte_size, checksum, created_at)
       VALUES ('movie', 'Heat.mkv', 'video/x-matroska', '{"identified":true}', 'linode', 4, 'sum', ?) RETURNING id`,
    )
      .bind(LONG_AGO)
      .first<number>("id"))!;
    bucket.objects.set(bucket.pathOf("movie"), {
      bytes: new Uint8Array([0x1a, 0x45, 0xdf, 0xa3]),
      headers: new Headers(),
    });

    const { body } = await sendJson("POST", "/api/import/videos", { signed_blob_id: await signedBlobId(env, id) });

    expect(await pending()).toEqual([
      { kind: "convert_video", record_type: "Video", record_id: (body as { id: number }).id, details: null },
    ]);
  });
});

// A track of the listener's with audio attached, and the work its upload left.
async function uploadedTrack(name = "Archangel.mp3") {
  await sendMultipart("POST", "/api/v1/tracks", audio(name));
  const track = await lastTrack();
  const work = (
    await env.DB.prepare(`SELECT id, kind FROM pending_work WHERE record_id = ? ORDER BY id`)
      .bind(track)
      .all<{ id: number; kind: string }>()
  ).results;
  return { track, work: Object.fromEntries(work.map((row) => [row.kind, row.id])) };
}

const trackRow = (id: number) =>
  env.DB.prepare(`SELECT * FROM tracks WHERE id = ?`).bind(id).first<Record<string, unknown>>();
const report = (id: number, body: Record<string, unknown>) => sendJson("POST", `/api/import/work/${id}`, body);
const fail = (id: number, error: string) => sendJson("POST", `/api/import/work/${id}/failure`, { error });

describe("GET /api/import/work", () => {
  it("lists the user's pending work oldest first, each with a presigned URL for its file", async () => {
    const { track, work } = await uploadedTrack();
    const key = (await env.DB.prepare(
      `SELECT b.key FROM active_storage_blobs b JOIN active_storage_attachments a ON a.blob_id = b.id WHERE a.record_id = ?`,
    )
      .bind(track)
      .first<string>("key"))!;

    const { status, body } = await sendJson("GET", "/api/import/work");

    expect(status).toBe(200);
    expect(body).toEqual({
      work: [
        {
          id: work.tags,
          kind: "tags",
          track_id: track,
          details: { given: {}, cover: false },
          file: { url: expect.any(String), filename: "Archangel.mp3", content_type: "audio/mpeg", byte_size: 4 },
        },
        expect.objectContaining({ id: work.loudness, kind: "loudness", track_id: track, details: null }),
      ],
    });
    const url = new URL((body as { work: { file: { url: string } }[] }).work[0]!.file.url);
    expect(`${url.origin}${url.pathname}`).toBe(`https://test-bucket.us-mia-1.linodeobjects.com/media/files/${key}`);
    expect(url.searchParams.get("X-Amz-Expires")).toBe("3600");
    expect(url.searchParams.has("X-Amz-Signature")).toBe(true);
  });

  it("leaves out work that failed three times", async () => {
    const { work } = await uploadedTrack();
    for (let i = 0; i < 3; i++) await fail(work.tags!, "unreadable");

    const { body } = await sendJson("GET", "/api/import/work");

    expect((body as { work: { kind: string }[] }).work.map((item) => item.kind)).toEqual(["loudness"]);
  });

  it("drops work whose track is gone", async () => {
    const { track } = await uploadedTrack();
    await sendJson("DELETE", `/api/v1/tracks/${track}`);

    const { body } = await sendJson("GET", "/api/import/work");

    expect(body).toEqual({ work: [] });
    expect(await pending()).toEqual([]);
  });

  it("lists no other user's work", async () => {
    await uploadedTrack();
    await env.DB.prepare(`UPDATE tracks SET user_id = (SELECT max(id) + 1 FROM users)`).run();

    expect((await sendJson("GET", "/api/import/work")).body).toEqual({ work: [] });
  });
});

describe("POST /api/import/work/:id", () => {
  it("files a loudness measurement on the track, and the work is done", async () => {
    const { track, work } = await uploadedTrack();

    const { status } = await report(work.loudness!, { loudness_lufs: -9.87, loudness_gain_db: -4.13 });

    expect(status).toBe(200);
    expect(await trackRow(track)).toMatchObject({ loudness_lufs: -9.87, loudness_gain_db: -4.13 });
    expect((await pending()).map((row) => row.kind)).toEqual(["tags"]);
  });

  it("files a duration and bitrate, keeping the track's own where the file gives none", async () => {
    const artist = await createArtist(listener, "Burial");
    const track = await createTrack(listener, await createAlbum(listener, artist, "Untrue"), artist, "Archangel", {
      bitrate: 192,
    });
    await sendMultipart("POST", `/api/v1/tracks/${track}/audio`, audio("Archangel.m4a"));
    const [work] = await pending();
    const id = (await env.DB.prepare(`SELECT id FROM pending_work`).first<number>("id"))!;

    await report(id, { duration: 238.5, bitrate: null });

    expect(work!.kind).toBe("audio_details");
    expect(await trackRow(track)).toMatchObject({ duration: 238.5, bitrate: 192 });
  });

  it("answers 404 for work that isn't pending, or isn't the user's", async () => {
    const { work } = await uploadedTrack();
    await report(work.loudness!, { loudness_lufs: -9, loudness_gain_db: -4 });
    await env.DB.prepare(`UPDATE tracks SET user_id = (SELECT max(id) + 1 FROM users)`).run();

    expect((await report(work.loudness!, { loudness_lufs: -9, loudness_gain_db: -4 })).status).toBe(404);
    expect((await report(work.tags!, {})).status).toBe(404);
  });
});

describe("POST /api/import/work/:id/failure", () => {
  it("counts a failed try and keeps its error", async () => {
    const { work } = await uploadedTrack();

    const { status, body } = await fail(work.tags!, "ffprobe: Invalid data found when processing input");

    expect([status, body]).toEqual([200, { attempts: 1 }]);
    expect(
      await env.DB.prepare(`SELECT attempts, last_error FROM pending_work WHERE id = ?`).bind(work.tags).first(),
    ).toEqual({ attempts: 1, last_error: "ffprobe: Invalid data found when processing input" });
  });
});

const TAGS = {
  title: "Archangel",
  artist: "Burial",
  album: "Untrue",
  year: 2007,
  genre: "dubstep",
  track_number: 2,
  disc_number: 1,
  duration: 238.4,
  bitrate: 320,
};
const JPEG_BASE64 = btoa(String.fromCharCode(0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1));

const filedUnder = (track: number) =>
  env.DB.prepare(
    `SELECT tracks.title, tracks.track_number, tracks.disc_number, tracks.duration, tracks.bitrate,
            artists.name AS artist, albums.title AS album, albums.year, albums.genre, albums.artist_id = tracks.artist_id AS paired
       FROM tracks JOIN artists ON artists.id = tracks.artist_id JOIN albums ON albums.id = tracks.album_id
      WHERE tracks.id = ?`,
  )
    .bind(track)
    .first();
const coverOf = (track: number) =>
  env.DB.prepare(
    `SELECT b.filename, b.content_type FROM active_storage_attachments a JOIN active_storage_blobs b ON b.id = a.blob_id
      WHERE a.record_type = 'Album' AND a.name = 'cover_image' AND a.record_id = (SELECT album_id FROM tracks WHERE id = ?)`,
  )
    .bind(track)
    .first();

describe("a tags result", () => {
  it("retitles the track and files it under its artist and album, as MetadataExtractor's tags would have", async () => {
    const { track, work } = await uploadedTrack();

    await report(work.tags!, TAGS);

    expect(await filedUnder(track)).toEqual({
      title: "Archangel",
      track_number: 2,
      disc_number: 1,
      duration: 238.4,
      bitrate: 320,
      artist: "Burial",
      album: "Untrue",
      year: 2007,
      genre: "dubstep",
      paired: 1,
    });
    expect(
      await env.DB.prepare(`SELECT track_id FROM tracks_search WHERE tracks_search MATCH 'Burial'`).all(),
    ).toMatchObject({ results: [{ track_id: track }] });
  });

  it("keeps the file's name as the title, under Unknown Artist, when the file has no tags", async () => {
    const { track, work } = await uploadedTrack();

    await report(work.tags!, { title: null, artist: null, album: null, duration: 238.4 });

    expect(await filedUnder(track)).toMatchObject({
      title: "Archangel",
      disc_number: 1,
      duration: 238.4,
      artist: "Unknown Artist",
      album: "Unknown Album",
    });
  });

  it("lets what an agent gave win over the tags", async () => {
    await createMcpKey(listener);
    await callTool("upload_track", {
      filename: "Archangel.mp3",
      audio_base64: btoa("ID3 not really audio"),
      title: "Archangel (Live)",
      artist_name: "Burial & Four Tet",
      track_number: 7,
    });
    const id = (await env.DB.prepare(`SELECT id FROM pending_work WHERE kind = 'tags'`).first<number>("id"))!;

    await report(id, TAGS);

    expect(await filedUnder(await lastTrack())).toMatchObject({
      title: "Archangel (Live)",
      artist: "Burial & Four Tet",
      album: "Untrue",
      track_number: 7,
      paired: 1,
    });
  });

  it("gives the album the tags' picture when the upload asked for it and the album has none", async () => {
    await sendMultipart("POST", "/api/import/tracks", audio("Archangel.mp3"));
    const track = await lastTrack();
    const id = (await env.DB.prepare(`SELECT id FROM pending_work WHERE kind = 'tags'`).first<number>("id"))!;

    await report(id, { ...TAGS, cover_art: JPEG_BASE64, cover_art_mime_type: "image/jpeg" });

    expect(await coverOf(track)).toEqual({ filename: "cover.jpg", content_type: "image/jpeg" });
  });

  it("leaves the album without a cover when the upload didn't ask for one", async () => {
    const { track, work } = await uploadedTrack();

    await report(work.tags!, { ...TAGS, cover_art: JPEG_BASE64, cover_art_mime_type: "image/jpeg" });

    expect(await coverOf(track)).toBeNull();
  });
});

async function convertedBlob(byteSize = 9) {
  const id = (await env.DB.prepare(
    `INSERT INTO active_storage_blobs (key, filename, content_type, metadata, service_name, byte_size, checksum, created_at)
     VALUES ('converted', 'Archangel.mp3', 'audio/mpeg', '{"identified":true}', 'linode', ?, 'sum', ?) RETURNING id`,
  )
    .bind(byteSize, LONG_AGO)
    .first<number>("id"))!;
  return { id, signed: await signedBlobId(env, id) };
}

const audioBlobOf = (track: number) =>
  env.DB.prepare(
    `SELECT blob_id FROM active_storage_attachments WHERE record_type = 'Track' AND name = 'audio_file' AND record_id = ?`,
  )
    .bind(track)
    .all<{ blob_id: number }>();

describe("a convert_audio result", () => {
  it("files the MP3 in place of the source, as AudioConversionJob does", async () => {
    const { track, work } = await uploadedTrack("Archangel.wav");
    const [source] = (await audioBlobOf(track)).results;
    const mp3 = await convertedBlob(9);

    const { status } = await report(work.convert_audio!, {
      signed_blob_id: mp3.signed,
      title: null,
      track_number: null,
      disc_number: null,
      bitrate: 245,
      duration: 238.5,
    });

    expect(status).toBe(200);
    expect((await audioBlobOf(track)).results).toEqual([{ blob_id: mp3.id }]);
    expect(await trackRow(track)).toMatchObject({
      title: "Archangel",
      file_format: "mp3",
      file_size: 9,
      bitrate: 245,
      duration: 238.5,
    });
    expect(await env.DB.prepare(`SELECT blob_id FROM blob_purges`).all()).toMatchObject({
      results: [{ blob_id: source!.blob_id }],
    });
  });

  it("then waits for the MP3's loudness", async () => {
    const { track, work } = await uploadedTrack("Archangel.wav");

    await report(work.convert_audio!, { signed_blob_id: (await convertedBlob()).signed, duration: 238.5 });

    expect((await pending()).map((row) => [row.kind, row.record_id])).toEqual([
      ["tags", track],
      ["loudness", track],
    ]);
  });

  it("names the track's artist, and its unknown album, from the MP3's tags", async () => {
    const { track, work } = await uploadedTrack("Archangel.wav");

    await report(work.convert_audio!, {
      signed_blob_id: (await convertedBlob()).signed,
      artist: "Burial",
      album: "Untrue",
      cover_art: JPEG_BASE64,
      cover_art_mime_type: "image/jpeg",
    });

    expect(await filedUnder(track)).toMatchObject({ artist: "Burial", album: "Untrue" });
    expect(await coverOf(track)).toEqual({ filename: "cover.jpg", content_type: "image/jpeg" });
  });

  it("answers 422 without a converted file", async () => {
    const { track, work } = await uploadedTrack("Archangel.wav");

    const { status } = await report(work.convert_audio!, { signed_blob_id: "forged--sig" });

    expect(status).toBe(422);
    expect((await trackRow(track))!.file_format).toBe("wav");
  });
});
