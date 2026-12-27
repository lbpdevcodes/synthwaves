import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import {
  addToPlaylist,
  attach,
  attachAudio,
  createAlbum,
  createArtist,
  createPlaylist,
  createTrack,
  createUser,
  favorite,
  recordPlay,
  resetLibrary,
} from "../support/library";
import { createVisitor, open, read, signedIn } from "../support/web";

let listener: number;

beforeEach(async () => {
  await resetLibrary();
  listener = await createVisitor();
});

interface Listed {
  id: number | "favorites";
  name: string;
  tracks_count: number;
  cover_ids: number[];
  last_played_at: string | null;
}
const listed = async () => (await read<{ playlists: Listed[] }>("/web/playlists")).playlists;

const coverOf = (albumId: number) =>
  env.DB.prepare(`SELECT blob_id FROM active_storage_attachments WHERE record_type = 'Album' AND record_id = ?`)
    .bind(albumId)
    .first<number>("blob_id");

async function createSong(title: string, { cover = false } = {}) {
  const artist = await createArtist(listener, `Artist of ${title}`);
  const album = await createAlbum(listener, artist, `Album of ${title}`);
  if (cover) await attach("Album", album, "cover_image", { key: title, filename: "c.jpg", content_type: "image/jpeg" });
  const track = await createTrack(listener, album, artist, title, { duration: 200 });
  await attachAudio(track);
  return { artist, album, track };
}

describe("GET /web/playlists", () => {
  it("lists the visitor's playlists, A to Z, with their track counts", async () => {
    await createPlaylist(listener, "night bus", { playlist_tracks_count: 3 });
    await createPlaylist(listener, "Afternoon");
    await createPlaylist(await createUser("someone@example.com", "x"), "Not yours");

    expect(await listed()).toEqual([
      { id: expect.any(Number), name: "Afternoon", tracks_count: 0, cover_ids: [], last_played_at: null },
      { id: expect.any(Number), name: "night bus", tracks_count: 3, cover_ids: [], last_played_at: null },
    ]);
  });

  it("gives each playlist its first four different covers, in its order", async () => {
    const playlist = await createPlaylist(listener, "Night Bus");
    const songs: Awaited<ReturnType<typeof createSong>>[] = [];
    for (const title of ["a", "b", "c", "d", "e"]) songs.push(await createSong(title, { cover: true }));
    const order = [songs[2]!, songs[2]!, songs[0]!, songs[4]!, songs[1]!, songs[3]!];
    for (const [position, song] of order.entries()) await addToPlaylist(playlist, song.track, position + 1);

    const covers = await Promise.all([2, 0, 4, 1].map((index) => coverOf(songs[index]!.album)));
    expect((await listed())[0]!.cover_ids).toEqual(covers);
  });

  it("says when a song of the playlist was last played", async () => {
    const { track } = await createSong("a");
    await addToPlaylist(await createPlaylist(listener, "Night Bus"), track, 1);
    await recordPlay(listener, track, "2026-12-02 08:00:00.000000");
    await recordPlay(listener, track, "2026-12-03 08:00:00.000000");

    expect((await listed())[0]!.last_played_at).toBe("2026-12-03 08:00:00.000000");
  });

  it("puts Favorites first once there is a favorite song", async () => {
    await createPlaylist(listener, "Afternoon");
    const { track, album } = await createSong("a", { cover: true });
    await favorite(listener, "Track", track, "2026-12-02 08:00:00.000000");

    expect(
      (await listed()).map(({ id, name, tracks_count, cover_ids }) => [id, name, tracks_count, cover_ids]),
    ).toEqual([
      ["favorites", "Favorites", 1, [await coverOf(album)]],
      [expect.any(Number), "Afternoon", 0, []],
    ]);
  });

  it("answers 401 without a session", async () => {
    const response = await open("/web/playlists");

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Unauthorized" });
  });
});

describe("GET /web/playlists/:id", () => {
  it("answers the whole playlist in order, each track with what the player needs", async () => {
    const artist = await createArtist(listener, "Burial");
    const album = await createAlbum(listener, artist, "Untrue");
    await attach("Album", album, "cover_image", { key: "c", filename: "c.jpg", content_type: "image/jpeg" });
    const archangel = await createTrack(listener, album, artist, "Archangel", {
      duration: 238.5,
      loudness_gain_db: -3.2,
    });
    const nearDark = await createTrack(listener, album, artist, "Near Dark", { duration: 233 });
    await attachAudio(archangel);
    const playlist = await createPlaylist(listener, "Night Bus");
    await addToPlaylist(playlist, nearDark, 1);
    await addToPlaylist(playlist, archangel, 2);
    const shared = {
      artist: "Burial",
      artist_id: artist,
      album: "Untrue",
      album_id: album,
      cover_id: await coverOf(album),
    };

    expect(await read(`/web/playlists/${playlist}`)).toEqual({
      id: playlist,
      name: "Night Bus",
      tracks: [
        { ...shared, id: nearDark, title: "Near Dark", duration: 233, has_audio: false, gain_db: null },
        { ...shared, id: archangel, title: "Archangel", duration: 238.5, has_audio: true, gain_db: -3.2 },
      ],
    });
  });

  it("answers the favorite songs as a playlist, newest favorite first", async () => {
    const older = await createSong("older");
    const newer = await createSong("newer");
    await favorite(listener, "Track", older.track, "2026-12-01 08:00:00.000000");
    await favorite(listener, "Track", newer.track, "2026-12-02 08:00:00.000000");

    const favorites = await read<{ name: string; tracks: { title: string }[] }>("/web/playlists/favorites");

    expect(favorites.name).toBe("Favorites");
    expect(favorites.tracks.map(({ title }) => title)).toEqual(["newer", "older"]);
  });

  it("answers 404 for someone else's playlist", async () => {
    const theirs = await createPlaylist(await createUser("someone@example.com", "x"), "Theirs");

    expect((await open(`/web/playlists/${theirs}`, await signedIn())).status).toBe(404);
  });
});
