import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import {
  addToPlaylist,
  attachAudio,
  createAlbum,
  createArtist,
  createPlaylist,
  createTrack,
  createUser,
  favorite,
  indexTrack,
  resetLibrary,
  tag,
} from "../support/library";
import { callTool, createMcpKey } from "../support/mcp";
import { createListener } from "../support/subsonic";

let listener: number;
let burial: number;
let untrue: number;
let archangel: number;
let nearDark: number;

beforeEach(async () => {
  await resetLibrary();
  await env.DB.prepare("DELETE FROM rate_limits").run();
  listener = await createListener();
  await createMcpKey(listener);
  burial = await createArtist(listener, "Burial");
  untrue = await createAlbum(listener, burial, "Untrue", { year: 2007, genre: "Dubstep" });
  archangel = await createTrack(listener, untrue, burial, "Archangel", { track_number: 2, duration: 238.5 });
  nearDark = await createTrack(listener, untrue, burial, "Near Dark", { track_number: 3, duration: 233 });
  await attachAudio(archangel);
  await indexTrack(archangel, "Archangel", "Burial", "Untrue");
  await indexTrack(nearDark, "Near Dark", "Burial", "Untrue");
});

describe("MCP read tools", () => {
  it("search finds artists, albums and tracks by a fragment", async () => {
    const { json } = await callTool("search", { query: "ar" });

    expect(json.artists).toEqual([]);
    expect(json.tracks.map((track: { title: string }) => track.title).sort()).toEqual(["Archangel", "Near Dark"]);
  });

  it("match_tracks resolves each query, exact before partial, with the artist when given", async () => {
    const { json } = await callTool("match_tracks", { queries: ["Burial - archangel", "Dark", "Nothing Here"] });

    expect(json.results).toEqual([
      {
        query: "Burial - archangel",
        matched: true,
        track: { id: archangel, title: "Archangel", artist: "Burial" },
        confidence: "exact",
      },
      {
        query: "Dark",
        matched: true,
        track: { id: nearDark, title: "Near Dark", artist: "Burial" },
        confidence: "partial",
      },
      { query: "Nothing Here", matched: false, track: null, confidence: null },
    ]);
  });

  it("list_artists lists the summary of each, with a count", async () => {
    await createArtist(listener, "Kode9", "music", { created_at: "2027-01-01 00:00:00.000000" });

    const { json } = await callTool("list_artists", { limit: 1 });

    expect(json).toEqual({ artists: [{ id: expect.any(Number), category: "music", name: "Kode9" }], count: 1 });
  });

  it("get_artist answers the artist with its albums", async () => {
    const { json } = await callTool("get_artist", { artist_id: burial });

    expect(json).toMatchObject({ id: burial, name: "Burial", albums_count: 1, tracks_count: 2 });
    expect(json.albums).toEqual([expect.objectContaining({ id: untrue, title: "Untrue", tracks_count: 2 })]);
  });

  it("answers Record not found for another user's record", async () => {
    const other = await createUser("other@example.com", "pw");
    const theirs = await createArtist(other, "Theirs");

    expect(await callTool("get_artist", { artist_id: theirs })).toMatchObject({
      isError: true,
      text: "Record not found",
    });
  });

  it("list_albums lists albums with their artist, filtered by artist", async () => {
    const { json } = await callTool("list_albums", { artist_id: burial });

    expect(json.count).toBe(1);
    expect(json.albums[0]).toMatchObject({ id: untrue, title: "Untrue", artist: { id: burial, name: "Burial" } });
  });

  it("get_album answers the album, its tracks in order and their total duration", async () => {
    const { json } = await callTool("get_album", { album_id: untrue });

    expect(json).toMatchObject({ id: untrue, title: "Untrue", total_duration: 471.5 });
    expect(json.tracks.map((track: { title: string; has_audio: boolean }) => [track.title, track.has_audio])).toEqual([
      ["Archangel", true],
      ["Near Dark", false],
    ]);
  });

  it("list_tracks filters by genre and full-text title", async () => {
    await tag(listener, { type: "Track", id: nearDark }, "garage");

    expect((await callTool("list_tracks", { genre: "Garage" })).json.tracks).toEqual([
      expect.objectContaining({ id: nearDark, title: "Near Dark" }),
    ]);
    expect((await callTool("list_tracks", { q: "archangel" })).json.count).toBe(1);
  });

  it("get_track answers the full track", async () => {
    const { json } = await callTool("get_track", { track_id: archangel });

    expect(json).toMatchObject({
      id: archangel,
      title: "Archangel",
      has_audio: true,
      artist: { id: burial, name: "Burial" },
      album: { id: untrue, title: "Untrue" },
    });
    expect(json).not.toHaveProperty("tags");
  });

  describe("playlists", () => {
    let night: number;
    let entries: number[];

    beforeEach(async () => {
      night = await createPlaylist(listener, "Night");
      entries = [await addToPlaylist(night, nearDark, 1), await addToPlaylist(night, archangel, 2)];
    });

    it("list_playlists lists them with their track counts", async () => {
      const { json } = await callTool("list_playlists", { q: "nig" });

      expect(json).toEqual({
        playlists: [expect.objectContaining({ id: night, name: "Night", tracks_count: 2 })],
        count: 1,
      });
    });

    it("list_playlists sorts as asked", async () => {
      await createPlaylist(listener, "Afternoon");

      const { json } = await callTool("list_playlists", { sort: "name", direction: "asc" });

      expect(json.playlists.map((playlist: { name: string }) => playlist.name)).toEqual(["Afternoon", "Night"]);
    });

    it("get_playlist answers every entry in order, with its playlist_track_id", async () => {
      const { json } = await callTool("get_playlist", { playlist_id: night });

      expect(json).toMatchObject({ id: night, name: "Night", total_duration: 471.5 });
      expect(json.tracks).toEqual([
        {
          position: 1,
          playlist_track_id: entries[0],
          track: {
            id: nearDark,
            title: "Near Dark",
            duration: 233,
            has_audio: false,
            artist: { id: burial, name: "Burial" },
            album: { id: untrue, title: "Untrue" },
          },
        },
        expect.objectContaining({ position: 2, playlist_track_id: entries[1] }),
      ]);
      expect(json).not.toHaveProperty("pagination");
    });

    it("get_playlist pages compact rows", async () => {
      const { json } = await callTool("get_playlist", { playlist_id: night, compact: true, page: 2, per_page: 1 });

      expect(json.tracks).toEqual([
        {
          position: 2,
          playlist_track_id: entries[1],
          track_id: archangel,
          title: "Archangel",
          artist: "Burial",
          duration: 238.5,
        },
      ]);
      expect(json.pagination).toEqual({ page: 2, per_page: 1, total_pages: 2, total_count: 2 });
    });
  });

  it("list_favorites lists the newest first, of one type", async () => {
    await favorite(listener, "Track", archangel, "2026-12-01 00:00:00.000000");
    await favorite(listener, "Artist", burial, "2026-12-02 00:00:00.000000");

    const { json } = await callTool("list_favorites", { type: "Track" });

    expect(json.count).toBe(1);
    expect(json.favorites[0]).toMatchObject({ favorable_type: "Track", favorable_id: archangel });
  });
});
