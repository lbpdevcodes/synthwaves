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
const artistNamed = (name: string) =>
  env.DB.prepare("SELECT * FROM artists WHERE name = ?").bind(name).first<Record<string, unknown>>();

describe("POST /api/v1/artists", () => {
  it("creates the user's artist, a music one unless told, and answers its full view", async () => {
    const { status, body } = await sendJson("POST", "/api/v1/artists", { artist: { name: "Kode9" } });

    const made = await artistNamed("Kode9");
    expect(status).toBe(201);
    expect(made).toMatchObject({ user_id: listener, category: "music", image_url: null });
    expect(made!.created_at).toBe(made!.updated_at);
    expect(Object.keys(body)).toEqual([
      "id",
      "albums_count",
      "category",
      "created_at",
      "image_url",
      "name",
      "tracks_count",
    ]);
    expect(body).toMatchObject({ id: made!.id, albums_count: 0, tracks_count: 0, category: "music", name: "Kode9" });
  });

  it("wraps a flat body under artist, as Rails' params wrapper does", async () => {
    await sendJson("POST", "/api/v1/artists", { name: "Night Vale", category: "podcast", user_id: 999 });

    expect(await artistNamed("Night Vale")).toMatchObject({ category: "podcast", user_id: listener });
  });

  it("refuses a name the user already has, in the same case, with 422", async () => {
    const stranger = await createUser("stranger@example.com", "secret");
    await createArtist(stranger, "Kode9");

    const taken = await sendJson("POST", "/api/v1/artists", { artist: { name: "Burial" } });
    const otherCase = await sendJson("POST", "/api/v1/artists", { artist: { name: "burial" } });
    const theirs = await sendJson("POST", "/api/v1/artists", { artist: { name: "Kode9" } });

    expect(taken).toMatchObject({ status: 422, body: { errors: ["Name has already been taken"] } });
    expect([otherCase.status, theirs.status]).toEqual([201, 201]);
  });

  it("refuses a blank or missing name with 422", async () => {
    for (const artist of [{ name: " \n" }, { category: "music" }, { name: "", category: "" }])
      expect(await sendJson("POST", "/api/v1/artists", { artist })).toMatchObject({
        status: 422,
        body: { errors: ["Name can't be blank"] },
      });
    expect(await count("artists")).toBe(1);
  });

  it("crashes, as Rails does, on a category that isn't music or podcast, saving nothing", async () => {
    for (const category of ["film", "Music", "", null, true])
      expect((await sendJson("POST", "/api/v1/artists", { artist: { name: "Kode9", category } })).status).toBe(500);
    expect((await sendJson("POST", "/api/v1/artists", { artist: { name: "", category: "film" } })).status).toBe(500);
    expect(await count("artists")).toBe(1);
  });

  it("answers 400 without artist params and 500 when artist isn't a hash", async () => {
    expect((await sendJson("POST", "/api/v1/artists", { other: 1 })).status).toBe(400);
    expect((await sendJson("POST", "/api/v1/artists", { artist: "Kode9" })).status).toBe(500);
  });
});

describe("PATCH /api/v1/artists/:id", () => {
  let untrue: number;
  let archangel: number;
  let nearDark: number;

  beforeEach(async () => {
    untrue = await createAlbum(listener, burial, "Untrue");
    archangel = await createTrack(listener, untrue, burial, "Archangel");
    nearDark = await createTrack(listener, untrue, burial, "Near Dark");
    for (const [id, title] of [
      [archangel, "Archangel"],
      [nearDark, "Near Dark"],
    ] as const)
      await indexTrack(id, title, "Burial", "Untrue");
  });

  const searchRows = () =>
    all("SELECT track_id, track_title, artist_name, album_title FROM tracks_search ORDER BY rowid");

  it("renames the artist and adds each of its tracks to the search index again, keeping the old rows", async () => {
    const { status, body } = await sendJson("PATCH", `/api/v1/artists/${burial}`, {
      artist: { name: "Burial & Four Tet" },
    });

    expect(status).toBe(200);
    expect(body).toMatchObject({ id: burial, name: "Burial & Four Tet", albums_count: 1, tracks_count: 2 });
    expect((await artistNamed("Burial & Four Tet"))!.updated_at).not.toBe("2026-01-01 00:00:00.000000");
    expect(await searchRows()).toEqual([
      { track_id: String(archangel), track_title: "Archangel", artist_name: "Burial", album_title: "Untrue" },
      { track_id: String(nearDark), track_title: "Near Dark", artist_name: "Burial", album_title: "Untrue" },
      { track_id: archangel, track_title: "Archangel", artist_name: "Burial & Four Tet", album_title: "Untrue" },
      { track_id: nearDark, track_title: "Near Dark", artist_name: "Burial & Four Tet", album_title: "Untrue" },
    ]);
  });

  it("writes nothing when nothing changes, and reindexes nothing on a category change", async () => {
    await env.DB.prepare("UPDATE artists SET updated_at = ? WHERE id = ?").bind(LONG_AGO, burial).run();

    const same = await send("PUT", `/api/v1/artists/${burial}`, {
      text: '{"artist":{"name":"Burial"}}',
      type: "application/json",
    });
    const unchanged = (await artistNamed("Burial"))!.updated_at;
    await sendJson("PATCH", `/api/v1/artists/${burial}`, { artist: { category: "podcast" } });

    expect([same.status, unchanged]).toEqual([200, LONG_AGO]);
    expect(await artistNamed("Burial")).toMatchObject({ category: "podcast" });
    expect((await searchRows()).length).toBe(2);
  });

  it("refuses a name another of the user's artists has with 422", async () => {
    await createArtist(listener, "Kode9");

    expect(await sendJson("PATCH", `/api/v1/artists/${burial}`, { artist: { name: "Kode9" } })).toMatchObject({
      status: 422,
      body: { errors: ["Name has already been taken"] },
    });
  });

  it("answers 404 for another user's artist or an unknown one, before reading params", async () => {
    const stranger = await createUser("stranger@example.com", "secret");
    const theirs = await createArtist(stranger, "Kode9");

    for (const id of [theirs, 999999])
      expect(await sendJson("PATCH", `/api/v1/artists/${id}`, {})).toMatchObject({
        status: 404,
        body: { error: "Not found" },
      });
  });

  it("crashes, as Rails does, on a blank category", async () => {
    expect((await sendJson("PATCH", `/api/v1/artists/${burial}`, { artist: { category: "" } })).status).toBe(500);
    expect(await artistNamed("Burial")).toMatchObject({ category: "music" });
  });
});

describe("DELETE /api/v1/artists/:id", () => {
  it("takes the artist's albums and tracks with everything that hangs off them", async () => {
    const kode9 = await createArtist(listener, "Kode9");
    const untrue = await createAlbum(listener, burial, "Untrue");
    const theirAlbum = await createAlbum(listener, kode9, "Memories");
    const archangel = await createTrack(listener, untrue, burial, "Archangel");
    const guest = await createTrack(listener, untrue, kode9, "Guest on Untrue");
    const feature = await createTrack(listener, theirAlbum, burial, "Burial on Memories");
    const kept = await createTrack(listener, theirAlbum, kode9, "Kode9's own");
    const playlist = await createPlaylist(listener, "Night Bus", { updated_at: LONG_AGO });
    await addToPlaylist(playlist, kept, 1);
    await addToPlaylist(playlist, archangel, 2);
    await addToPlaylist(playlist, feature, 3);
    await addToPlaylist(playlist, kept, 4);
    for (const track of [archangel, guest, feature, kept]) {
      await recordPlay(listener, track, LONG_AGO);
      await favorite(listener, "Track", track, LONG_AGO);
      await tag(listener, { type: "Track", id: track }, "garage");
      await attach("Track", track, "audio_file", { key: `audio-${track}`, filename: "song.mp3" });
      await indexTrack(track, "x", "y", "z");
    }
    await favorite(listener, "Album", untrue, LONG_AGO);
    await favorite(listener, "Artist", burial, LONG_AGO);
    await favorite(listener, "Artist", kode9, LONG_AGO);
    await tag(listener, { type: "Album", id: untrue }, "garage");
    await tag(listener, { type: "Artist", id: burial }, "garage");
    await attach("Album", untrue, "cover_image", { key: "cover", filename: "cover.jpg" });

    const answer = await send("DELETE", `/api/v1/artists/${burial}`);

    expect([answer.status, answer.body]).toEqual([204, null]);
    expect(await all("SELECT id FROM artists ORDER BY id")).toEqual([{ id: kode9 }]);
    expect(await all("SELECT id FROM albums")).toEqual([{ id: theirAlbum }]);
    expect(await all("SELECT id FROM tracks")).toEqual([{ id: kept }]);
    expect(await all("SELECT track_id, position FROM playlist_tracks ORDER BY position")).toEqual([
      { track_id: kept, position: 1 },
      { track_id: kept, position: 4 },
    ]);
    expect(await all(`SELECT playlist_tracks_count, updated_at FROM playlists`)).toEqual([
      { playlist_tracks_count: 2, updated_at: LONG_AGO },
    ]);
    expect(await all("SELECT track_id FROM play_histories")).toEqual([{ track_id: kept }]);
    expect(await all("SELECT favorable_type, favorable_id FROM favorites ORDER BY id")).toEqual([
      { favorable_type: "Track", favorable_id: kept },
      { favorable_type: "Artist", favorable_id: kode9 },
    ]);
    expect(await all("SELECT taggable_type, taggable_id FROM taggings ORDER BY id")).toEqual([
      { taggable_type: "Track", taggable_id: kept },
      { taggable_type: "Album", taggable_id: untrue },
      { taggable_type: "Artist", taggable_id: burial },
    ]);
    expect(await all("SELECT record_type, record_id FROM active_storage_attachments")).toEqual([
      { record_type: "Track", record_id: kept },
    ]);
    expect([await count("active_storage_blobs"), await count("tracks_search")]).toEqual([5, 4]);
  });

  it("takes only the first of a track's duplicate audio attachments by blob, as Rails' has_one finds it", async () => {
    const archangel = await createTrack(listener, await createAlbum(listener, burial, "Untrue"), burial, "Archangel");
    const blob = (key: string) =>
      env.DB.prepare(
        `INSERT INTO active_storage_blobs (key, filename, byte_size, service_name, created_at) VALUES (?, 'song.mp3', 1, 'linode', ?) RETURNING id`,
      )
        .bind(key, LONG_AGO)
        .first<number>("id");
    const [first, second] = [await blob("first"), await blob("second")];
    for (const blobId of [second, first])
      await env.DB.prepare(
        `INSERT INTO active_storage_attachments (name, record_type, record_id, blob_id, created_at) VALUES ('audio_file', 'Track', ?, ?, ?)`,
      )
        .bind(archangel, blobId, LONG_AGO)
        .run();

    await send("DELETE", `/api/v1/artists/${burial}`);

    expect(await all("SELECT blob_id FROM active_storage_attachments")).toEqual([{ blob_id: second }]);
  });

  it("answers 404 for another user's artist or an unknown one", async () => {
    const stranger = await createUser("stranger@example.com", "secret");
    const theirs = await createArtist(stranger, "Kode9");

    for (const id of [theirs, 999999])
      expect(await send("DELETE", `/api/v1/artists/${id}`)).toMatchObject({
        status: 404,
        body: { error: "Not found" },
      });
    expect(await count("artists")).toBe(2);
  });
});
