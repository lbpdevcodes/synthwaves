import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { arrange } from "../../src/subsonic/smart-playlist-shuffle";
import {
  addToPlaylist,
  attachAudio,
  createAlbum,
  createArtist,
  createPlaylist,
  createTrack,
  createUser,
  createVideo,
  favorite,
  resetLibrary,
  savePosition,
} from "../support/library";
import { LISTENER, createListener, subsonicJson, subsonicResponse } from "../support/subsonic";

let listener: number;
let artist: number;
let album: number;
let tracks: number[];

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
  artist = await createArtist(listener, "Burial");
  album = await createAlbum(listener, artist, "Untrue");
  tracks = [];
  for (const title of ["Archangel", "Near Dark", "Ghost Hardware"]) {
    const track = await createTrack(listener, album, artist, title, { duration: 100 });
    await attachAudio(track);
    tracks.push(track);
  }
});

const all = async <Row = Record<string, unknown>>(sql: string) => (await env.DB.prepare(sql).all<Row>()).results;
const failed = (code: number, message: string) => ({ status: "failed", error: { code, message } });
const entriesOf = (playlist: number) =>
  all<{ track_id: number; position: number }>(
    `SELECT track_id, position FROM playlist_tracks WHERE playlist_id = ${playlist} ORDER BY position`,
  );

describe("createPlaylist", () => {
  it("makes a playlist with the name given and answers its entry", async () => {
    const answer = await subsonicJson("createPlaylist", { name: "Night Bus" });

    const [made] = await all<{ id: number; name: string }>(`SELECT id, name FROM playlists`);
    expect(made!.name).toBe("Night Bus");
    expect(answer.playlist).toEqual({
      id: String(made!.id),
      name: "Night Bus",
      songCount: 0,
      duration: 0,
      owner: LISTENER.email,
      public: false,
    });
  });

  it("names a playlist New Playlist when no name is given", async () => {
    await subsonicJson("createPlaylist");

    expect(await all(`SELECT name FROM playlists`)).toEqual([{ name: "New Playlist" }]);
  });

  it("fills it with songId in order, and counts them", async () => {
    const answer = await subsonicJson("createPlaylist", [
      ["name", "Night Bus"],
      ["songId[]", String(tracks[2])],
      ["songId[]", String(tracks[0])],
    ]);

    const [made] = await all<{ id: number; playlist_tracks_count: number }>(
      `SELECT id, playlist_tracks_count FROM playlists`,
    );
    expect(await entriesOf(made!.id)).toEqual([
      { track_id: tracks[2], position: 1 },
      { track_id: tracks[0], position: 2 },
    ]);
    expect(made!.playlist_tracks_count).toBe(2);
    expect(answer.playlist).toMatchObject({ songCount: 2, duration: 200 });
  });

  it("takes only the last of a repeated songId, as Rails does", async () => {
    await subsonicJson("createPlaylist", [
      ["name", "Night Bus"],
      ["songId", String(tracks[0])],
      ["songId", String(tracks[1])],
    ]);

    expect(await all(`SELECT track_id FROM playlist_tracks`)).toEqual([{ track_id: tracks[1] }]);
  });

  it("replaces the songs of playlistId's playlist, and renames it", async () => {
    const playlist = await createPlaylist(listener, "Old");
    await addToPlaylist(playlist, tracks[0]!, 1);
    await addToPlaylist(playlist, tracks[1]!, 2);

    const answer = await subsonicJson("createPlaylist", [
      ["playlistId", String(playlist)],
      ["name", "Renamed"],
      ["songId", String(tracks[2])],
    ]);

    expect(await entriesOf(playlist)).toEqual([{ track_id: tracks[2], position: 1 }]);
    expect(await all(`SELECT name, playlist_tracks_count FROM playlists`)).toEqual([
      { name: "Renamed", playlist_tracks_count: 1 },
    ]);
    expect(answer.playlist).toMatchObject({ id: String(playlist), name: "Renamed", songCount: 1 });
  });

  it("keeps playlistId's songs and name when neither is given", async () => {
    const playlist = await createPlaylist(listener, "Keep");
    await addToPlaylist(playlist, tracks[0]!, 1);

    await subsonicJson("createPlaylist", { playlistId: String(playlist) });

    expect(await all(`SELECT name FROM playlists`)).toEqual([{ name: "Keep" }]);
    expect(await entriesOf(playlist)).toEqual([{ track_id: tracks[0], position: 1 }]);
  });

  it("refuses a virtual playlist", async () => {
    const answer = await subsonicJson("createPlaylist", { playlistId: "favorites", name: "x" });

    expect(answer).toMatchObject(failed(70, "Cannot modify a virtual playlist"));
  });

  it("refuses another user's playlist", async () => {
    const other = await createPlaylist(await createUser("other@example.com", "pw"), "Theirs");

    const answer = await subsonicJson("createPlaylist", { playlistId: String(other), name: "Mine now" });

    expect(answer).toMatchObject(failed(70, "Playlist not found"));
    expect(await all(`SELECT name FROM playlists`)).toEqual([{ name: "Theirs" }]);
  });

  it("crashes on a blank name, as RecordInvalid does", async () => {
    const response = await subsonicResponse("createPlaylist", { name: " ", f: "json" });

    expect(response.status).toBe(422);
    expect(await all(`SELECT id FROM playlists`)).toEqual([]);
  });

  it("crashes at a songId that names no track, keeping the songs before it", async () => {
    const playlist = await createPlaylist(listener, "Half");
    await addToPlaylist(playlist, tracks[0]!, 1);

    const response = await subsonicResponse("createPlaylist", [
      ["playlistId", String(playlist)],
      ["songId[]", String(tracks[1])],
      ["songId[]", "999999"],
      ["songId[]", String(tracks[2])],
      ["f", "json"],
    ]);

    expect(response.status).toBe(422);
    expect(await entriesOf(playlist)).toEqual([{ track_id: tracks[1], position: 1 }]);
  });
});

describe("deletePlaylist", () => {
  it("deletes the playlist and its songs", async () => {
    const playlist = await createPlaylist(listener, "Gone");
    await addToPlaylist(playlist, tracks[0]!, 1);

    const answer = await subsonicJson("deletePlaylist", { id: String(playlist) });

    expect(answer.status).toBe("ok");
    expect(await all(`SELECT id FROM playlists`)).toEqual([]);
    expect(await all(`SELECT id FROM playlist_tracks`)).toEqual([]);
  });

  it("refuses a virtual playlist", async () => {
    expect(await subsonicJson("deletePlaylist", { id: "all" })).toMatchObject(
      failed(70, "Cannot delete a virtual playlist"),
    );
  });

  it("refuses a playlist the user doesn't have", async () => {
    expect(await subsonicJson("deletePlaylist", { id: "999999" })).toMatchObject(failed(70, "Playlist not found"));
  });
});

describe("shufflePlaylist", () => {
  it("asks for an id", async () => {
    expect(await subsonicJson("shufflePlaylist")).toMatchObject(failed(10, "Required parameter is missing: id"));
  });

  it("saves a stored playlist in a new order and answers its songs in it", async () => {
    const playlist = await createPlaylist(listener, "Mix");
    for (const [index, track] of tracks.entries()) await addToPlaylist(playlist, track, index + 1);

    const answer = await subsonicJson("shufflePlaylist", { id: String(playlist) });

    const saved = await entriesOf(playlist);
    expect(saved.map((entry) => entry.position)).toEqual([1, 2, 3]);
    expect(saved.map((entry) => entry.track_id)).not.toEqual(tracks);
    expect([...saved.map((entry) => entry.track_id)].sort()).toEqual([...tracks].sort());
    const entry = (answer.playlist as { entry: { id: string }[] }).entry;
    expect(entry.map((song) => Number(song.id))).toEqual(saved.map((row) => row.track_id));
  });

  it("saves a seed for a virtual playlist and answers its songs in that order", async () => {
    for (const track of tracks) await favorite(listener, "Track", track, "2026-01-01 00:00:00.000000");

    const answer = await subsonicJson("shufflePlaylist", { id: "favorites" });

    const [shuffle] = await all<{ list: string; seed: number }>(`SELECT list, seed FROM smart_playlist_shuffles`);
    expect(shuffle!.list).toBe("favorites");
    const entry = (answer.playlist as { id: string; entry: { id: string }[] }).entry;
    expect(entry.map((song) => Number(song.id))).toEqual(arrange(tracks, shuffle!.seed));
  });

  it("refuses a playlist the user doesn't have", async () => {
    expect(await subsonicJson("shufflePlaylist", { id: "999999" })).toMatchObject(failed(70, "Playlist not found"));
  });
});

describe("star and unstar", () => {
  const favorites = () =>
    all(`SELECT favorable_type, favorable_id FROM favorites ORDER BY favorable_type, favorable_id`);

  it("star favorites the song, album and artist named", async () => {
    const answer = await subsonicJson("star", {
      id: String(tracks[0]),
      albumId: String(album),
      artistId: String(artist),
    });

    expect(answer.status).toBe("ok");
    expect(await favorites()).toEqual([
      { favorable_type: "Album", favorable_id: album },
      { favorable_type: "Artist", favorable_id: artist },
      { favorable_type: "Track", favorable_id: tracks[0] },
    ]);
  });

  it("star leaves a favorite as it is", async () => {
    await favorite(listener, "Track", tracks[0]!, "2026-01-01 00:00:00.000000");

    await subsonicJson("star", { id: String(tracks[0]) });

    expect(await all(`SELECT created_at FROM favorites`)).toEqual([{ created_at: "2026-01-01 00:00:00.000000" }]);
  });

  it("star passes over another user's song and an unknown id", async () => {
    const other = await createUser("other@example.com", "pw");
    const theirs = await createTrack(
      other,
      await createAlbum(other, await createArtist(other, "Them"), "Theirs"),
      await createArtist(other, "Also"),
      "Not yours",
    );

    await subsonicJson("star", [
      ["id[]", String(theirs)],
      ["id[]", "999999"],
      ["id[]", String(tracks[1])],
    ]);

    expect(await favorites()).toEqual([{ favorable_type: "Track", favorable_id: tracks[1] }]);
  });

  it("star takes only the last of a repeated id, as Rails does", async () => {
    await subsonicJson("star", [
      ["id", String(tracks[0])],
      ["id", String(tracks[1])],
    ]);

    expect(await favorites()).toEqual([{ favorable_type: "Track", favorable_id: tracks[1] }]);
  });

  it("unstar removes the favorites named", async () => {
    await favorite(listener, "Track", tracks[0]!, "2026-01-01 00:00:00.000000");
    await favorite(listener, "Track", tracks[1]!, "2026-01-01 00:00:00.000000");
    await favorite(listener, "Album", album, "2026-01-01 00:00:00.000000");

    await subsonicJson("unstar", [
      ["id[]", String(tracks[0])],
      ["id[]", String(tracks[1])],
      ["albumId", String(album)],
    ]);

    expect(await favorites()).toEqual([]);
  });
});

describe("scrobble", () => {
  it("records a play at the time given, in milliseconds", async () => {
    const answer = await subsonicJson("scrobble", { id: String(tracks[0]), time: "1700000000123" });

    expect(answer.status).toBe("ok");
    expect(await all(`SELECT track_id, played_at FROM play_histories`)).toEqual([
      { track_id: tracks[0], played_at: "2023-11-14 22:13:20.123000" },
    ]);
  });

  it("records a play now when no time is given", async () => {
    await subsonicJson("scrobble", { id: String(tracks[0]) });

    const [play] = await all<{ played_at: string }>(`SELECT played_at FROM play_histories`);
    expect(Date.now() - Date.parse(`${play!.played_at.slice(0, 19).replace(" ", "T")}Z`)).toBeLessThan(60_000);
  });

  it("records nothing for a now-playing notice", async () => {
    const answer = await subsonicJson("scrobble", { id: String(tracks[0]), submission: "false" });

    expect(answer.status).toBe("ok");
    expect(await all(`SELECT id FROM play_histories`)).toEqual([]);
  });

  it("refuses a song the user doesn't have", async () => {
    expect(await subsonicJson("scrobble", { id: "999999" })).toMatchObject(failed(70, "Song not found"));
  });
});

describe("savePlaybackPosition", () => {
  let video: number;

  beforeEach(async () => {
    video = await createVideo(listener, "Heat");
  });

  const positions = () => all(`SELECT video_id, position FROM video_playback_positions`);

  it("saves where the user stopped a video", async () => {
    const answer = await subsonicJson("savePlaybackPosition", { id: String(video), position: "61.5s" });

    expect(answer.status).toBe("ok");
    expect(await positions()).toEqual([{ video_id: video, position: 61.5 }]);
  });

  it("moves a saved position", async () => {
    await savePosition(listener, video, 10);

    await subsonicJson("savePlaybackPosition", { id: String(video), position: "20" });

    expect(await positions()).toEqual([{ video_id: video, position: 20 }]);
  });

  it("refuses a video the user doesn't have", async () => {
    expect(await subsonicJson("savePlaybackPosition", { id: "999999", position: "1" })).toMatchObject(
      failed(70, "Video not found"),
    );
  });

  it("crashes on a negative position, as RecordInvalid does", async () => {
    const response = await subsonicResponse("savePlaybackPosition", { id: String(video), position: "-1", f: "json" });

    expect(response.status).toBe(422);
    expect(await positions()).toEqual([]);
  });
});
