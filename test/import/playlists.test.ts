import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { createAlbum, createArtist, createPlaylist, createTrack, createUser, resetLibrary } from "../support/library";
import { rest, sendForm, sendJson } from "../support/rest";
import { createListener } from "../support/subsonic";

let listener: number;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
});

const all = async (sql: string) => (await env.DB.prepare(sql).all()).results;
const importPlaylist = (body: unknown) => sendJson("POST", "/api/import/playlists", body);

describe("POST /api/import/playlists", () => {
  it("asks for a name", async () => {
    const { status, body } = await importPlaylist({ name: " ", tracks: [] });

    expect([status, body]).toEqual([422, { error: "name is required" }]);
    expect(await all(`SELECT id FROM playlists`)).toEqual([]);
  });

  it("refuses a name the user already has, as a conflict", async () => {
    await createPlaylist(listener, "Road Trip");

    const { status, body } = await importPlaylist({ name: "Road Trip" });

    expect([status, body]).toEqual([409, { error: "Playlist 'Road Trip' already exists" }]);
  });

  it("takes a name another user has, or one that differs in case", async () => {
    await createPlaylist(await createUser("other@example.com", "pw"), "Road Trip");
    await createPlaylist(listener, "road trip");

    expect((await importPlaylist({ name: "Road Trip" })).status).toBe(201);
  });

  it("puts in the tracks it finds by title, artist and album, in any case, and lists the rest", async () => {
    const burial = await createArtist(listener, "Burial");
    const untrue = await createAlbum(listener, burial, "Untrue");
    const archangel = await createTrack(listener, untrue, burial, "Archangel");
    const etched = await createTrack(listener, untrue, burial, "Etched Headplate");

    const { status, body } = await importPlaylist({
      name: "Night Bus",
      tracks: [
        { title: "etched headplate", artist: "BURIAL", album: "untrue" },
        { title: "Archangel", artist: "Burial", album: "Kindred" },
        { title: "Archangel", artist: "Burial", album: "Untrue" },
        { title: "Missing" },
      ],
    });

    const [made] = await all(`SELECT id, name, playlist_tracks_count FROM playlists`);
    expect([status, body]).toEqual([
      201,
      {
        id: made!.id,
        name: "Night Bus",
        tracks_matched: 2,
        tracks_not_found: 2,
        not_found: [
          { title: "Archangel", artist: "Burial", album: "Kindred" },
          { title: "Missing", artist: null, album: null },
        ],
      },
    ]);
    expect(made!.playlist_tracks_count).toBe(2);
    expect(await all(`SELECT track_id, position FROM playlist_tracks ORDER BY position`)).toEqual([
      { track_id: etched, position: 1 },
      { track_id: archangel, position: 2 },
    ]);
  });

  it("finds only the user's own tracks, the first by id when several match", async () => {
    const other = await createUser("other@example.com", "pw");
    const theirArtist = await createArtist(other, "Burial");
    await createTrack(other, await createAlbum(other, theirArtist, "Untrue"), theirArtist, "Archangel");
    const burial = await createArtist(listener, "Burial");
    const untrue = await createAlbum(listener, burial, "Untrue");
    const first = await createTrack(listener, untrue, burial, "Archangel");
    await createTrack(listener, untrue, burial, "Archangel");

    await importPlaylist({ name: "Mine", tracks: [{ title: "Archangel", artist: "Burial", album: "Untrue" }] });

    expect(await all(`SELECT track_id FROM playlist_tracks`)).toEqual([{ track_id: first }]);
  });

  it("makes an empty playlist when no tracks are sent", async () => {
    const { status, body } = await importPlaylist({ name: "Empty" });

    expect([status, body]).toMatchObject([201, { tracks_matched: 0, tracks_not_found: 0, not_found: [] }]);
  });

  it("reads one track sent as a hash, not a list", async () => {
    const burial = await createArtist(listener, "Burial");
    const track = await createTrack(listener, await createAlbum(listener, burial, "Untrue"), burial, "Archangel");

    await importPlaylist({ name: "One", tracks: { title: "Archangel", artist: "Burial", album: "Untrue" } });

    expect(await all(`SELECT track_id FROM playlist_tracks`)).toEqual([{ track_id: track }]);
  });

  it("reads a form post's tracks[][title]", async () => {
    const burial = await createArtist(listener, "Burial");
    const track = await createTrack(listener, await createAlbum(listener, burial, "Untrue"), burial, "Archangel");

    const { status } = await sendForm("POST", "/api/import/playlists", [
      ["name", "Form"],
      ["tracks[][title]", "Archangel"],
      ["tracks[][artist]", "Burial"],
      ["tracks[][album]", "Untrue"],
    ]);

    expect(status).toBe(201);
    expect(await all(`SELECT track_id FROM playlist_tracks`)).toEqual([{ track_id: track }]);
  });

  it("crashes on a track that isn't a hash, keeping the playlist and what it put in before it", async () => {
    const burial = await createArtist(listener, "Burial");
    await createTrack(listener, await createAlbum(listener, burial, "Untrue"), burial, "Archangel");

    const { status } = await importPlaylist({
      name: "Broken",
      tracks: [{ title: "Archangel", artist: "Burial", album: "Untrue" }, "Etched Headplate"],
    });

    expect(status).toBe(500);
    expect(await all(`SELECT name, playlist_tracks_count FROM playlists`)).toEqual([
      { name: "Broken", playlist_tracks_count: 1 },
    ]);
  });

  it("asks for a token", async () => {
    const response = await rest("/api/import/playlists", {
      method: "POST",
      body: JSON.stringify({ name: "x" }),
      headers: { "content-type": "application/json" },
    });

    expect(response.status).toBe(401);
  });
});
