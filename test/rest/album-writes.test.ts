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

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
  burial = await createArtist(listener, "Burial");
});

const LONG_AGO = "2026-01-01 00:00:00.000000";
const all = async (sql: string) => (await env.DB.prepare(sql).all()).results;
const count = async (table: string) =>
  (await env.DB.prepare(`SELECT count(*) AS n FROM "${table}"`).first<number>("n"))!;
const albumTitled = (title: string) =>
  env.DB.prepare("SELECT * FROM albums WHERE title = ?").bind(title).first<Record<string, unknown>>();
const post = (album: unknown) => sendJson("POST", "/api/v1/albums", { album });

describe("POST /api/v1/albums", () => {
  it("creates the user's album under an artist by id, and answers its full view", async () => {
    const { status, body } = await post({ title: "Untrue", artist_id: String(burial), year: "2007x", genre: "Garage" });

    const made = await albumTitled("Untrue");
    expect(status).toBe(201);
    expect(made).toMatchObject({ user_id: listener, artist_id: burial, year: 2007, genre: "Garage" });
    expect(Object.keys(body)).toEqual([
      "id",
      "artist",
      "cover_image_url",
      "created_at",
      "genre",
      "title",
      "tracks_count",
      "year",
    ]);
    expect(body).toMatchObject({
      id: made!.id,
      artist: { id: burial, name: "Burial" },
      cover_image_url: null,
      tracks_count: 0,
    });
  });

  it("casts the year as Rails casts an integer attribute", async () => {
    const years = [];
    for (const [index, year] of ["abc", 1.9, true, " ", "1_999", " -12"].entries()) {
      await post({ title: `Album ${index}`, artist_id: burial, year });
      years.push((await albumTitled(`Album ${index}`))!.year);
    }

    expect(years).toEqual([0, 1, 1, null, 1999, -12]);
  });

  it("files the album under the user's artist named, ignoring ASCII case, over any artist_id", async () => {
    const stranger = await createUser("stranger@example.com", "secret");
    await createArtist(stranger, "Kode9");

    await post({ title: "Untrue", artist_name: " BURIAL\n" });
    await post({ title: "Memories", artist_name: "Kode9", artist_id: burial });

    const kode9 = await env.DB.prepare("SELECT * FROM artists WHERE name = 'Kode9' AND user_id = ?")
      .bind(listener)
      .first<{ id: number; category: string }>();
    expect(kode9).toMatchObject({ category: "music" });
    expect((await albumTitled("Untrue"))!.artist_id).toBe(burial);
    expect((await albumTitled("Memories"))!.artist_id).toBe(kode9!.id);
  });

  it("answers Rails' 422 page when the user's artist has a capital LOWER can't fold, and the name is taken", async () => {
    await createArtist(listener, "ÉDITH");

    expect(await post({ title: "La Vie", artist_name: "ÉDITH" })).toMatchObject({
      status: 422,
      body: "Unprocessable Content",
    });
    expect([await count("artists"), await count("albums")]).toEqual([2, 0]);
  });

  it("wraps a flat body's columns, which leave out artist_name", async () => {
    await sendJson("POST", "/api/v1/albums", { title: "Untrue", artist_id: burial, artist_name: "Kode9" });

    expect([(await albumTitled("Untrue"))!.artist_id, await count("artists")]).toEqual([burial, 1]);
  });

  it("refuses an album Rails won't save with 422 and its messages, in order", async () => {
    const stranger = await createUser("stranger@example.com", "secret");
    const theirs = await createArtist(stranger, "Kode9");
    await createAlbum(listener, burial, "Untrue");

    const errors = [];
    for (const album of [
      { title: "Untrue", artist_id: burial },
      { title: " ", artist_id: burial },
      { title: "x" },
      { title: "x", artist_id: "abc" },
      { genre: "x" },
      { title: "x", artist_id: theirs },
    ])
      errors.push((await post(album)).body.errors);

    expect(errors).toEqual([
      ["Title has already been taken"],
      ["Title can't be blank"],
      ["Artist must exist"],
      ["Artist must exist"],
      ["Artist must exist", "Title can't be blank"],
      ["Artist must be in the same library"],
    ]);
  });

  it("makes no artist when the album fails", async () => {
    expect((await post({ title: "", artist_name: "Kode9" })).status).toBe(422);

    expect(await count("artists")).toBe(1);
  });

  it("answers 400 without album params and 500 when album isn't a hash", async () => {
    expect((await sendJson("POST", "/api/v1/albums", { other: 1 })).status).toBe(400);
    expect((await sendJson("POST", "/api/v1/albums", { album: "Untrue" })).status).toBe(500);
  });
});

describe("PATCH /api/v1/albums/:id", () => {
  let kode9: number;
  let untrue: number;
  let archangel: number;
  let guest: number;

  beforeEach(async () => {
    kode9 = await createArtist(listener, "Kode9");
    untrue = await createAlbum(listener, burial, "Untrue", { updated_at: LONG_AGO });
    archangel = await createTrack(listener, untrue, burial, "Archangel", { updated_at: LONG_AGO });
    guest = await createTrack(listener, untrue, kode9, "Guest", { updated_at: LONG_AGO });
  });

  const patch = (album: unknown) => sendJson("PATCH", `/api/v1/albums/${untrue}`, { album });
  const searchRows = () => all("SELECT track_id, artist_name, album_title FROM tracks_search ORDER BY rowid");
  const tracks = () => all("SELECT id, artist_id, updated_at FROM tracks ORDER BY id");

  it("saves a new genre without reindexing", async () => {
    const { status, body } = await patch({ genre: "Garage" });

    expect([status, body.genre, body.tracks_count]).toEqual([200, "Garage", 2]);
    expect((await albumTitled("Untrue"))!.updated_at).not.toBe(LONG_AGO);
    expect(await searchRows()).toEqual([]);
  });

  it("moves the album and all its tracks to the artist named, then indexes each track again", async () => {
    await indexTrack(archangel, "Archangel", "Burial", "Untrue");

    const { body } = await patch({ artist_name: "Four Tet", title: "Untrue (Reissue)" });

    const fourTet = body.artist.id as number;
    expect(body.artist).toEqual({ id: fourTet, name: "Four Tet" });
    expect(await tracks()).toEqual([
      { id: archangel, artist_id: fourTet, updated_at: LONG_AGO },
      { id: guest, artist_id: fourTet, updated_at: LONG_AGO },
    ]);
    expect(await searchRows()).toEqual([
      { track_id: String(archangel), artist_name: "Burial", album_title: "Untrue" },
      { track_id: archangel, artist_name: "Four Tet", album_title: "Untrue (Reissue)" },
      { track_id: guest, artist_name: "Four Tet", album_title: "Untrue (Reissue)" },
    ]);
  });

  it("indexes each track under its own artist when only the title changes", async () => {
    await patch({ title: "Untrue (Reissue)" });

    expect((await tracks()).map((track) => track.artist_id)).toEqual([burial, kode9]);
    expect(await searchRows()).toEqual([
      { track_id: archangel, artist_name: "Burial", album_title: "Untrue (Reissue)" },
      { track_id: guest, artist_name: "Kode9", album_title: "Untrue (Reissue)" },
    ]);
  });

  it("keeps the artist for a blank name, and writes nothing when nothing changes", async () => {
    const answer = await send("PUT", `/api/v1/albums/${untrue}`, {
      text: JSON.stringify({ album: { artist_name: " ", title: "Untrue", artist_id: String(burial) } }),
      type: "application/json",
    });

    expect([answer.status, answer.body.artist.id]).toEqual([200, burial]);
    expect((await albumTitled("Untrue"))!.updated_at).toBe(LONG_AGO);
  });

  it("refuses a blank title or a missing artist with 422", async () => {
    expect((await patch({ title: "" })).body).toEqual({ errors: ["Title can't be blank"] });
    expect((await patch({ artist_id: null })).body).toEqual({ errors: ["Artist must exist"] });
  });

  it("answers 404 for another user's album or an unknown one", async () => {
    const stranger = await createUser("stranger@example.com", "secret");
    const theirs = await createAlbum(stranger, await createArtist(stranger, "X"), "Theirs");

    for (const id of [theirs, 999999])
      expect(await sendJson("PATCH", `/api/v1/albums/${id}`, {})).toMatchObject({
        status: 404,
        body: { error: "Not found" },
      });
  });
});

describe("DELETE /api/v1/albums/:id", () => {
  it("takes the album's tracks, whoever's, with what hangs off them, and keeps the artist", async () => {
    const kode9 = await createArtist(listener, "Kode9");
    const untrue = await createAlbum(listener, burial, "Untrue");
    const archangel = await createTrack(listener, untrue, burial, "Archangel");
    const guest = await createTrack(listener, untrue, kode9, "Guest");
    const playlist = await createPlaylist(listener, "Night Bus", { updated_at: LONG_AGO });
    await addToPlaylist(playlist, guest, 1);
    for (const track of [archangel, guest]) {
      await recordPlay(listener, track, LONG_AGO);
      await favorite(listener, "Track", track, LONG_AGO);
      await tag(listener, { type: "Track", id: track }, "garage");
      await attach("Track", track, "audio_file", { key: `audio-${track}`, filename: "song.mp3" });
      await indexTrack(track, "x", "y", "z");
    }
    await favorite(listener, "Album", untrue, LONG_AGO);
    await tag(listener, { type: "Album", id: untrue }, "garage");
    await attach("Album", untrue, "cover_image", { key: "cover", filename: "cover.jpg" });

    const answer = await send("DELETE", `/api/v1/albums/${untrue}`);

    expect([answer.status, answer.body]).toEqual([204, null]);
    expect(await all("SELECT id FROM artists ORDER BY id")).toEqual([{ id: burial }, { id: kode9 }]);
    expect([await count("albums"), await count("tracks"), await count("playlist_tracks")]).toEqual([0, 0, 0]);
    expect(await all("SELECT playlist_tracks_count, updated_at FROM playlists")).toEqual([
      { playlist_tracks_count: 0, updated_at: LONG_AGO },
    ]);
    expect([
      await count("play_histories"),
      await count("favorites"),
      await count("active_storage_attachments"),
    ]).toEqual([0, 0, 0]);
    expect(await all("SELECT taggable_type FROM taggings")).toEqual([{ taggable_type: "Album" }]);
    expect([await count("active_storage_blobs"), await count("tracks_search")]).toEqual([3, 2]);
  });

  it("answers 404 for another user's album or an unknown one", async () => {
    const stranger = await createUser("stranger@example.com", "secret");
    const theirs = await createAlbum(stranger, await createArtist(stranger, "X"), "Theirs");

    for (const id of [theirs, 999999])
      expect(await send("DELETE", `/api/v1/albums/${id}`)).toMatchObject({ status: 404, body: { error: "Not found" } });
    expect(await count("albums")).toBe(1);
  });
});
