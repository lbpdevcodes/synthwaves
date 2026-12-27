import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import {
  addToPlaylist,
  attach,
  createAlbum,
  createArtist,
  createPlaylist,
  createTrack,
  createUser,
  favorite,
  indexTrack,
  recordPlay,
  resetLibrary,
  tag,
} from "../support/library";
import { send, sendJson } from "../support/rest";
import { createListener } from "../support/subsonic";

let listener: number;
let burial: number;
let untrue: number;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
  burial = await createArtist(listener, "Burial");
  untrue = await createAlbum(listener, burial, "Untrue");
});

const LONG_AGO = "2026-01-01 00:00:00.000000";
const all = async (sql: string) => (await env.DB.prepare(sql).all()).results;
const count = async (table: string) =>
  (await env.DB.prepare(`SELECT count(*) AS n FROM "${table}"`).first<number>("n"))!;
const trackTitled = (title: string) =>
  env.DB.prepare("SELECT * FROM tracks WHERE title = ?").bind(title).first<Record<string, unknown>>();
const post = (track: unknown) => sendJson("POST", "/api/v1/tracks", { track });

describe("POST /api/v1/tracks", () => {
  it("creates the user's track from track params, indexes it, and answers the full view", async () => {
    const { status, body } = await post({ title: "Archangel", artist_id: burial, album_id: String(untrue) });

    const made = await trackTitled("Archangel");
    expect(status).toBe(201);
    expect(made).toMatchObject({ user_id: listener, artist_id: burial, album_id: untrue, disc_number: 1 });
    expect(made!.created_at).toBe(made!.updated_at);
    expect(Object.keys(body)).toEqual([
      "id",
      "album",
      "artist",
      "bitrate",
      "content_rating",
      "created_at",
      "disc_number",
      "duration",
      "file_format",
      "file_size",
      "has_audio",
      "language",
      "lyrics",
      "release_year",
      "title",
      "track_number",
    ]);
    expect(body).toMatchObject({ id: made!.id, album: { id: untrue, title: "Untrue" }, has_audio: false });
    expect(
      await all("SELECT track_id, track_title, artist_name, album_title, typeof(track_id) AS type FROM tracks_search"),
    ).toEqual([
      { track_id: made!.id, track_title: "Archangel", artist_name: "Burial", album_title: "Untrue", type: "integer" },
    ]);
  });

  it("casts each param as its column's type", async () => {
    await post({
      title: "Archangel",
      artist_id: burial,
      album_id: untrue,
      track_number: "3x",
      disc_number: " ",
      duration: "1.5e2x",
      bitrate: 1.9,
      file_format: "mp3",
      file_size: "abc",
      lyrics: true,
    });

    expect(await trackTitled("Archangel")).toMatchObject({
      track_number: 3,
      disc_number: null,
      duration: 150,
      bitrate: 1,
      file_format: "mp3",
      file_size: 0,
      lyrics: "t",
    });
  });

  it("stores a duration of NaN or Infinity as text, as Rails' SQLite adapter does, and answers null", async () => {
    const { body } = await post({ title: "Archangel", artist_id: burial, album_id: untrue, duration: "NaN" });
    await post({ title: "Near Dark", artist_id: burial, album_id: untrue, duration: "-Infinity" });

    expect(body.duration).toBeNull();
    expect(await all("SELECT duration, typeof(duration) AS type FROM tracks ORDER BY id")).toEqual([
      { duration: "NaN", type: "text" },
      { duration: "-Infinity", type: "text" },
    ]);
  });

  it("wraps a flat body's columns under track", async () => {
    await sendJson("POST", "/api/v1/tracks", { title: "Archangel", artist_id: burial, album_id: untrue });

    expect(await count("tracks")).toBe(1);
  });

  it("refuses a track Rails won't save with 422 and its messages, in order", async () => {
    const stranger = await createUser("stranger@example.com", "secret");
    const theirArtist = await createArtist(stranger, "Kode9");
    const theirAlbum = await createAlbum(stranger, theirArtist, "Memories");

    const errors = [];
    for (const track of [
      { lyrics: "x" },
      { title: " ", artist_id: burial, album_id: untrue },
      { title: "x", artist_id: theirArtist, album_id: theirAlbum },
    ])
      errors.push((await post(track)).body.errors);

    expect(errors).toEqual([
      ["Album must exist", "Artist must exist", "Title can't be blank"],
      ["Title can't be blank"],
      ["Album must be in the same library", "Artist must be in the same library"],
    ]);
    expect([await count("tracks"), await count("tracks_search")]).toEqual([0, 0]);
  });

  it("asks for audio_file, signed_blob_id or track params when none is present", async () => {
    for (const body of [{}, { track: {} }, { track: "", other: 1 }])
      expect(await sendJson("POST", "/api/v1/tracks", body)).toMatchObject({
        status: 422,
        body: { error: "audio_file, signed_blob_id, or track params required" },
      });
  });

  it("crashes, as Rails does, on a track or audio_file param of the wrong shape", async () => {
    expect((await sendJson("POST", "/api/v1/tracks", { track: "Archangel" })).status).toBe(500);
    expect((await sendJson("POST", "/api/v1/tracks", { audio_file: "x", track: { title: "y" } })).status).toBe(500);
  });
});

describe("PATCH /api/v1/tracks/:id", () => {
  let archangel: number;

  beforeEach(async () => {
    archangel = await createTrack(listener, untrue, burial, "Archangel", { updated_at: LONG_AGO, release_year: 2007 });
    await indexTrack(archangel, "Archangel", "Burial", "Untrue");
  });

  const patch = (track: unknown) => sendJson("PATCH", `/api/v1/tracks/${archangel}`, { track });
  const current = () =>
    env.DB.prepare("SELECT * FROM tracks WHERE id = ?").bind(archangel).first<Record<string, unknown>>();
  const searchRows = () => all("SELECT track_title, artist_name, album_title FROM tracks_search");

  it("saves a new title and plain fields, answers the detail view, and leaves the search index alone", async () => {
    await tag(listener, { type: "Track", id: archangel }, "garage");

    const { status, body } = await patch({
      title: "Archangel (Remix)",
      track_number: "2",
      lyrics: "la",
      language: "en",
    });

    expect(status).toBe(200);
    expect(body).toMatchObject({ title: "Archangel (Remix)", track_number: 2, lyrics: "la", language: "en" });
    expect(body.tags).toEqual([{ tagging_id: expect.any(Number), name: "garage", tag_type: "genre" }]);
    expect((await current())!.updated_at).not.toBe(LONG_AGO);
    expect(await searchRows()).toEqual([{ track_title: "Archangel", artist_name: "Burial", album_title: "Untrue" }]);
  });

  it("reads title and release_year through to_s: true is a year of 0, and nil clears the year", async () => {
    await patch({ release_year: true });
    const truthy = (await current())!.release_year;
    await patch({ release_year: null });

    expect([truthy, (await current())!.release_year]).toEqual([0, null]);
    expect((await patch({ title: null })).body).toEqual({ errors: ["Title can't be blank"] });
  });

  it("moves the track to its album's title under a new artist, made for it", async () => {
    const { body } = await patch({ artist_name: "Four Tet" });

    const fourTet = (await env.DB.prepare("SELECT id FROM artists WHERE name = 'Four Tet'").first<number>("id"))!;
    const album = await env.DB.prepare("SELECT * FROM albums WHERE artist_id = ?").bind(fourTet).first();
    expect(album).toMatchObject({ title: "Untrue", user_id: listener, year: null });
    expect(await current()).toMatchObject({ artist_id: fourTet, album_id: album!.id });
    expect(body).toMatchObject({
      artist: { id: fourTet, name: "Four Tet" },
      album: { id: album!.id, title: "Untrue" },
    });
    expect(await count("albums")).toBe(2);
  });

  it("moves the track to the artist's album named, finding the one that exists", async () => {
    const kode9 = await createArtist(listener, "Kode9");
    const memories = await createAlbum(listener, kode9, "Memories");

    await patch({ artist_name: "KODE9", album_title: "Memories" });

    expect(await current()).toMatchObject({ artist_id: kode9, album_id: memories });
    expect(await count("albums")).toBe(2);
  });

  it("makes the album named under the track's own artist when a blank artist name is dropped", async () => {
    await patch({ album_title: "Untrue (Bonus)", artist_name: " " });

    const bonus = await env.DB.prepare("SELECT id, artist_id FROM albums WHERE title = 'Untrue (Bonus)'").first();
    expect(bonus).toEqual({ id: expect.any(Number), artist_id: burial });
    expect((await current())!.album_id).toBe(bonus!.id);
  });

  it("refuses with 422 and writes nothing when the artist named can't be made", async () => {
    await createArtist(listener, "ÉDITH");

    expect(await patch({ artist_name: "ÉDITH", lyrics: "x" })).toMatchObject({
      status: 422,
      body: { errors: ["Name has already been taken"] },
    });
    expect(await current()).toMatchObject({ artist_id: burial, lyrics: null, updated_at: LONG_AGO });
  });

  it("writes nothing when nothing changes, blank names included", async () => {
    const { status } = await patch({ artist_name: "", album_title: " ", language: null });

    expect([status, (await current())!.updated_at, await count("artists")]).toEqual([200, LONG_AGO, 1]);
  });

  it("answers 400 without track params, and 404 for another user's track or an unknown one", async () => {
    const stranger = await createUser("stranger@example.com", "secret");
    const theirArtist = await createArtist(stranger, "Kode9");
    const theirs = await createTrack(stranger, await createAlbum(stranger, theirArtist, "M"), theirArtist, "T");

    expect((await sendJson("PATCH", `/api/v1/tracks/${archangel}`, { other: 1 })).status).toBe(400);
    for (const id of [theirs, 999999])
      expect(await sendJson("PATCH", `/api/v1/tracks/${id}`, {})).toMatchObject({
        status: 404,
        body: { error: "Not found" },
      });
  });
});

describe("DELETE /api/v1/tracks/:id", () => {
  it("takes the track with what hangs off it, and keeps its album and artist", async () => {
    const archangel = await createTrack(listener, untrue, burial, "Archangel");
    const kept = await createTrack(listener, untrue, burial, "Near Dark");
    const playlist = await createPlaylist(listener, "Night Bus", { updated_at: LONG_AGO });
    await addToPlaylist(playlist, archangel, 1);
    await addToPlaylist(playlist, kept, 2);
    await recordPlay(listener, archangel, LONG_AGO);
    await favorite(listener, "Track", archangel, LONG_AGO);
    await tag(listener, { type: "Track", id: archangel }, "garage");
    await attach("Track", archangel, "audio_file", { key: "audio", filename: "song.mp3" });
    await indexTrack(archangel, "Archangel", "Burial", "Untrue");

    const answer = await send("DELETE", `/api/v1/tracks/${archangel}`);

    expect([answer.status, answer.body]).toEqual([204, null]);
    expect(await all("SELECT id FROM tracks")).toEqual([{ id: kept }]);
    expect(await all("SELECT track_id, position FROM playlist_tracks")).toEqual([{ track_id: kept, position: 2 }]);
    expect(await all("SELECT playlist_tracks_count, updated_at FROM playlists")).toEqual([
      { playlist_tracks_count: 1, updated_at: LONG_AGO },
    ]);
    expect([await count("play_histories"), await count("favorites"), await count("taggings")]).toEqual([0, 0, 0]);
    expect([await count("active_storage_attachments"), await count("active_storage_blobs")]).toEqual([0, 1]);
    expect([await count("albums"), await count("artists"), await count("tracks_search")]).toEqual([1, 1, 1]);
  });

  it("cleans up enrichment work and its claim when the track is destroyed", async () => {
    const archangel = await createTrack(listener, untrue, burial, "Archangel");
    const work = await env.DB.prepare(
      `INSERT INTO pending_work (kind, record_type, record_id, created_at, updated_at)
       VALUES ('musicbrainz', 'Track', ?, '2026-12-15 00:00:00', '2026-12-15 00:00:00') RETURNING id`,
    )
      .bind(archangel)
      .first<{ id: number }>();
    await env.DB.prepare(
      `INSERT INTO enrichment_claims (work_id, token, expires_at) VALUES (?, 'token', '2099-01-01 00:00:00')`,
    )
      .bind(work!.id)
      .run();

    expect((await send("DELETE", `/api/v1/tracks/${archangel}`)).status).toBe(204);

    expect(await count("pending_work")).toBe(0);
    expect(await count("enrichment_claims")).toBe(0);
  });

  it("keeps the waiting work of a video with the same id as the track", async () => {
    const archangel = await createTrack(listener, untrue, burial, "Archangel");
    await env.DB.prepare(
      `INSERT INTO pending_work (kind, record_type, record_id, created_at, updated_at)
       VALUES ('convert_video', 'Video', ?, '2026-12-15 00:00:00', '2026-12-15 00:00:00')`,
    )
      .bind(archangel)
      .run();

    expect((await send("DELETE", `/api/v1/tracks/${archangel}`)).status).toBe(204);

    expect(await count("pending_work")).toBe(1);
  });

  it("answers 404 for another user's track or an unknown one", async () => {
    const stranger = await createUser("stranger@example.com", "secret");
    const theirArtist = await createArtist(stranger, "Kode9");
    const theirs = await createTrack(stranger, await createAlbum(stranger, theirArtist, "M"), theirArtist, "T");

    for (const id of [theirs, 999999])
      expect(await send("DELETE", `/api/v1/tracks/${id}`)).toMatchObject({ status: 404, body: { error: "Not found" } });
    expect(await count("tracks")).toBe(1);
  });
});
