import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addToPlaylist,
  createAlbum,
  createArtist,
  createPlaylist,
  createTrack,
  favorite,
  resetLibrary,
} from "../support/library";
import { encryptField } from "../../src/crypto/field-encryption";
import { testBucket } from "../support/bucket";
import { fakeNetwork } from "../support/network";
import { countQueries } from "../support/d1-queries";
import { callTool, createMcpKey } from "../support/mcp";
import { createListener } from "../support/subsonic";
import { fakeYoutube } from "../support/youtube";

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
  untrue = await createAlbum(listener, burial, "Untrue", { year: 2007 });
  archangel = await createTrack(listener, untrue, burial, "Archangel", { disc_number: 1, track_number: 2 });
  nearDark = await createTrack(listener, untrue, burial, "Near Dark", { disc_number: 1, track_number: 1 });
});

afterEach(() => vi.restoreAllMocks());

const one = (sql: string) => env.DB.prepare(sql).first<Record<string, unknown>>();
const all = async (sql: string) => (await env.DB.prepare(sql).all()).results;

describe("MCP library write tools", () => {
  it("update_artist renames an artist", async () => {
    const { json } = await callTool("update_artist", { artist_id: burial, name: "Burial (UK)" });

    expect(json).toMatchObject({ id: burial, name: "Burial (UK)", tracks_count: 2 });
  });

  it("update_artist asks for something to change", async () => {
    expect(await callTool("update_artist", { artist_id: burial })).toMatchObject({
      isError: true,
      text: "Name at least one of name or category.",
    });
  });

  it("update_artist refuses a name another artist has", async () => {
    await createArtist(listener, "Kode9");

    expect(await callTool("update_artist", { artist_id: burial, name: "Kode9" })).toMatchObject({
      isError: true,
      text: "Name has already been taken",
    });
  });

  it("merge_artists folds the source into the target and counts what moved", async () => {
    const dupe = await createArtist(listener, "burial ");
    const album = await createAlbum(listener, dupe, "Street Halo");
    await createTrack(listener, album, dupe, "Stolen Dog");

    const { json } = await callTool("merge_artists", { target_artist_id: burial, source_artist_id: dupe });

    expect(json).toMatchObject({ absorbed_albums: 1, absorbed_tracks: 1, artist: { id: burial, tracks_count: 3 } });
    expect(await one(`SELECT id FROM artists WHERE id = ${dupe}`)).toBeNull();
  });

  it("update_album moves the album and every track to a named artist", async () => {
    const { json } = await callTool("update_album", { album_id: untrue, artist: "Kode9", year: 2008 });

    expect(json).toMatchObject({ id: untrue, year: 2008, artist: { name: "Kode9" } });
    expect(await all(`SELECT DISTINCT artist_id FROM tracks WHERE album_id = ${untrue}`)).toEqual([
      { artist_id: json.artist.id },
    ]);
  });

  it("merge_albums folds the source album's tracks into the target", async () => {
    const other = await createAlbum(listener, burial, "Untrue (Deluxe)");
    await createTrack(listener, other, burial, "Ghost Hardware");

    const { json } = await callTool("merge_albums", { target_album_id: untrue, source_album_id: other });

    expect(json).toMatchObject({ absorbed_tracks: 1, album: { id: untrue, tracks_count: 3 } });
  });

  it("update_tracks retags each track on its own and reports every row", async () => {
    const { json } = await callTool("update_tracks", {
      edits: [
        { track_id: archangel, title: "Archangel (Remaster)", artist: "burial", year: 2007 },
        { track_id: 999999, title: "Ghost" },
      ],
    });

    expect(json).toEqual({
      updated: 1,
      failed: 1,
      results: [
        {
          track_id: archangel,
          updated: true,
          title: "Archangel (Remaster)",
          artist: "Burial",
          album: "Untrue",
          release_year: 2007,
        },
        { track_id: 999999, updated: false, error: "Record not found" },
      ],
    });
  });
});

describe("MCP update_tracks limits", () => {
  // Each edit goes through the REST action, and a Worker invocation may run 1,000 D1 queries.
  it("runs 50 edits, each moving a track to a new artist and album, in under 1,000 D1 queries", async () => {
    const edits = Array.from({ length: 50 }, (_, i) => ({
      track_id: archangel,
      title: `Archangel ${i}`,
      artist: `Burial ${i}`,
      album: `Untrue ${i}`,
      year: 2007,
    }));
    const queries = countQueries(env.DB);

    const { json } = await callTool("update_tracks", { edits });

    expect(json.results).toHaveLength(50);
    expect(queries()).toBeLessThan(1000);
  });

  it("refuses more than 50 edits in one call", async () => {
    const edits = Array.from({ length: 51 }, () => ({ track_id: archangel, title: "Archangel" }));

    expect(await callTool("update_tracks", { edits })).toMatchObject({
      isError: true,
      text: expect.stringMatching(/^Send at most 50 edits per call/),
    });
  });

  it("answers an edit that changes nothing with the track as it is", async () => {
    const { json } = await callTool("update_tracks", { edits: [{ track_id: archangel }] });

    expect(json.results).toEqual([
      { track_id: archangel, updated: true, title: "Archangel", artist: "Burial", album: "Untrue", release_year: null },
    ]);
  });
});

describe("MCP playlist write tools", () => {
  it("create_playlist makes a playlist with the tracks in the order given", async () => {
    const { json } = await callTool("create_playlist", { name: "Night", track_ids: [archangel, nearDark, 999999] });

    expect(json).toMatchObject({ name: "Night", tracks_count: 2, added: 2 });
    expect(await all(`SELECT track_id, position FROM playlist_tracks ORDER BY position`)).toEqual([
      { track_id: archangel, position: 1 },
      { track_id: nearDark, position: 2 },
    ]);
  });

  it("create_playlist refuses a blank name", async () => {
    expect(await callTool("create_playlist", { name: "" })).toMatchObject({
      isError: true,
      text: "Name can't be blank",
    });
  });

  it("refuses more than 500 ids in one call", async () => {
    const ids = Array.from({ length: 501 }, (_, n) => n + 1);

    expect(await callTool("create_playlist", { name: "Huge", track_ids: ids })).toMatchObject({
      isError: true,
      text: expect.stringMatching(/^Send at most 500 ids per call/),
    });
  });

  describe("on a playlist", () => {
    let night: number;
    let first: number;

    beforeEach(async () => {
      night = await createPlaylist(listener, "Night");
      first = await addToPlaylist(night, nearDark, 1);
    });

    it("update_playlist renames it", async () => {
      expect((await callTool("update_playlist", { playlist_id: night, name: "Late" })).json).toMatchObject({
        id: night,
        name: "Late",
      });
    });

    it("delete_playlist deletes it and keeps the tracks", async () => {
      const { json } = await callTool("delete_playlist", { playlist_id: night });

      expect(json).toEqual({ deleted: true, id: night, name: "Night" });
      expect(await all("SELECT id FROM tracks")).toHaveLength(2);
    });

    it("add_tracks_to_playlist appends, skipping tracks already in it", async () => {
      const { json } = await callTool("add_tracks_to_playlist", {
        playlist_id: night,
        track_ids: [nearDark, archangel],
      });

      expect(json).toEqual({ added: 1, tracks_count: 2 });
    });

    it("add_tracks_to_playlist adds an album in disc and track order", async () => {
      await env.DB.prepare("DELETE FROM playlist_tracks").run();
      await env.DB.prepare("UPDATE playlists SET playlist_tracks_count = 0").run();

      const { json } = await callTool("add_tracks_to_playlist", { playlist_id: night, album_id: untrue });

      expect(json).toEqual({ added: 2, tracks_count: 2 });
      expect(await all("SELECT track_id FROM playlist_tracks ORDER BY position")).toEqual([
        { track_id: nearDark },
        { track_id: archangel },
      ]);
    });

    it("add_tracks_to_playlist takes exactly one of track_ids and album_id", async () => {
      expect(await callTool("add_tracks_to_playlist", { playlist_id: night })).toMatchObject({
        isError: true,
        text: "Pass exactly one of track_ids or album_id",
      });
    });

    it("remove_playlist_track removes one entry", async () => {
      expect((await callTool("remove_playlist_track", { playlist_id: night, playlist_track_id: first })).json).toEqual({
        removed: true,
        tracks_count: 0,
      });
    });

    it("remove_playlist_tracks removes entries by track", async () => {
      await addToPlaylist(night, archangel, 2);

      const { json } = await callTool("remove_playlist_tracks", { playlist_id: night, track_ids: [archangel] });

      expect(json).toEqual({ removed: 1, tracks_count: 1 });
    });

    it("reorder_playlist saves the order given", async () => {
      const second = await addToPlaylist(night, archangel, 2);

      const { json } = await callTool("reorder_playlist", { playlist_id: night, playlist_track_ids: [second, first] });

      expect(json).toEqual({ reordered: 2 });
      expect(await all("SELECT id FROM playlist_tracks ORDER BY position")).toEqual([{ id: second }, { id: first }]);
    });
  });

  it("create_playlist_from_album names it after the album, tracks in order", async () => {
    const { json } = await callTool("create_playlist_from_album", { album_id: untrue });

    expect(json).toMatchObject({ name: "Untrue", added: 2, tracks_count: 2 });
  });
});

describe("MCP favorite tools", () => {
  it("favorite favorites a track once", async () => {
    await callTool("favorite", { favorable_type: "Track", favorable_id: archangel });
    const { json } = await callTool("favorite", { favorable_type: "Track", favorable_id: archangel });

    expect(json).toMatchObject({ favorable_type: "Track", favorable_id: archangel });
    expect(await all("SELECT id FROM favorites")).toHaveLength(1);
  });

  it("unfavorite says whether it removed one", async () => {
    await favorite(listener, "Album", untrue, "2026-12-01 00:00:00.000000");

    expect((await callTool("unfavorite", { favorable_type: "Album", favorable_id: untrue })).json).toEqual({
      removed: true,
    });
    expect((await callTool("unfavorite", { favorable_type: "Album", favorable_id: untrue })).json).toEqual({
      removed: false,
    });
  });
});

describe("MCP upload_track", () => {
  it("files the audio under the artist and album given, titled by its file name", async () => {
    const bucket = await testBucket();

    const { json } = await callTool("upload_track", {
      filename: "Endorphin.mp3",
      audio_base64: btoa("ID3 not really audio"),
      artist_name: "Burial",
      album_title: "Untrue",
    });

    expect(json).toMatchObject({ title: "Endorphin", created: true, has_audio: true, artist: { id: burial } });
    expect(await bucket.keys()).toHaveLength(1);
  });

  it("refuses bytes that aren't strict base64", async () => {
    expect(await callTool("upload_track", { filename: "x.mp3", audio_base64: "not base64!" })).toMatchObject({
      isError: true,
      text: "audio_base64 is not valid base64",
    });
  });

  it("asks for a file name with an extension", async () => {
    expect(await callTool("upload_track", { filename: "song", audio_base64: btoa("abc") })).toMatchObject({
      isError: true,
      text: "filename must include an extension (e.g. song.mp3)",
    });
  });
});

describe("MCP import_youtube_playlist", () => {
  beforeEach(async () => {
    await env.DB.prepare(`UPDATE users SET youtube_api_key = ? WHERE id = ?`)
      .bind(await encryptField("yt-test-key", env.FIELD_ENCRYPTION_KEY), listener)
      .run();
    const youtube = fakeYoutube(
      {
        PLrip: {
          title: "FULL ALBUM - Discovery (Daft Punk) (2001)",
          channel: "Uploader",
          items: [{ id: "vRip00000001", title: "One More Time" }],
        },
        PLempty: { title: "Nothing Yet", channel: "Nobody", items: [] },
      },
      { vRip00000001: { channel: "Uploader", duration: "PT5M" } },
      {
        failures: {
          PLquota: () =>
            Response.json({ error: { message: "The request cannot be completed: quota exceeded." } }, { status: 403 }),
        },
      },
    );
    vi.restoreAllMocks();
    fakeNetwork(youtube.handle);
  });

  it("imports a playlist's metadata and answers the summary, as music by default", async () => {
    const { json } = await callTool("import_youtube_playlist", {
      url: "https://www.youtube.com/playlist?list=PLrip",
    });

    expect(json).toMatchObject({ track_ids: [expect.any(Number)], missing_audio: [expect.any(Object)] });
    expect(await one("SELECT category FROM artists WHERE name = 'Daft Punk'")).toEqual({ category: "music" });
  });

  it("answers the import's refusal as a tool error", async () => {
    expect(
      await callTool("import_youtube_playlist", { url: "https://www.youtube.com/playlist?list=PLempty" }),
    ).toMatchObject({ isError: true, text: "No videos found in that playlist" });
  });

  it("answers YouTube's own refusal as a tool error", async () => {
    expect(
      await callTool("import_youtube_playlist", { url: "https://www.youtube.com/playlist?list=PLquota" }),
    ).toMatchObject({ isError: true, text: "The request cannot be completed: quota exceeded." });
  });
});
