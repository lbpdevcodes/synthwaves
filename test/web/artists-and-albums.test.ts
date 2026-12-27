import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import {
  attach,
  attachAudio,
  createAlbum,
  createArtist,
  createTrack,
  createUser,
  recordPlay,
  resetLibrary,
} from "../support/library";
import { createVisitor, open, read, signedIn } from "../support/web";

let listener: number;
let clock: number;

beforeEach(async () => {
  await resetLibrary();
  listener = await createVisitor();
  clock = 0;
});

const play = async (trackId: number, times = 1) => {
  for (let i = 0; i < times; i++)
    await recordPlay(listener, trackId, `2026-12-02 08:00:${String(clock++).padStart(2, "0")}.000000`);
};
const song = async (album: number, artist: number, title: string, extra: Record<string, unknown> = {}) => {
  const id = await createTrack(listener, album, artist, title, extra);
  await attachAudio(id);
  return id;
};
const cover = async (album: number) => {
  await attach("Album", album, "cover_image", { key: `c${album}`, filename: "c.jpg", content_type: "image/jpeg" });
  return env.DB.prepare(`SELECT max(id) AS id FROM active_storage_blobs`).first<number>("id");
};

interface Artist {
  id: number;
  name: string;
  category: string;
  songs_count: number;
  plays_count: number;
  cover_id: number | null;
}
const artists = async () => (await read<{ artists: Artist[] }>("/web/artists")).artists;

interface Album {
  id: number;
  title: string;
  songs_count: number;
}
const albums = async () => (await read<{ albums: Album[] }>("/web/albums")).albums;

describe("GET /web/artists", () => {
  it("lists the visitor's artists, A to Z, with their songs and plays", async () => {
    const burial = await createArtist(listener, "Burial");
    const untrue = await createAlbum(listener, burial, "Untrue");
    await play(await song(untrue, burial, "Archangel"), 2);
    await song(untrue, burial, "Near Dark");
    const abba = await createArtist(listener, "abba", "podcast");
    await song(await createAlbum(listener, abba, "Gold"), abba, "SOS");
    const someone = await createUser("someone@example.com", "x");
    const theirs = await createArtist(someone, "Theirs");
    await createTrack(someone, await createAlbum(someone, theirs, "T"), theirs, "T");

    expect(await artists()).toEqual([
      { id: abba, name: "abba", category: "podcast", songs_count: 1, plays_count: 0, cover_id: null },
      { id: burial, name: "Burial", category: "music", songs_count: 2, plays_count: 2, cover_id: null },
    ]);
  });

  it("wears the cover of the album played most", async () => {
    const burial = await createArtist(listener, "Burial");
    const first = await createAlbum(listener, burial, "Burial");
    const untrue = await createAlbum(listener, burial, "Untrue");
    await cover(first);
    const untrueCover = await cover(untrue);
    await song(first, burial, "Distant Lights");
    await play(await song(untrue, burial, "Archangel"));

    expect((await artists())[0]!.cover_id).toBe(untrueCover);
  });

  it("leaves out an artist with no songs", async () => {
    await createArtist(listener, "Nobody");

    expect(await artists()).toEqual([]);
  });
});

describe("GET /web/artists/:id", () => {
  it("answers the artist's songs, most played first, and albums, newest first", async () => {
    const burial = await createArtist(listener, "Burial");
    const old = await createAlbum(listener, burial, "Burial", { year: 2006 });
    const untrue = await createAlbum(listener, burial, "Untrue", { year: 2007 });
    await song(old, burial, "Distant Lights");
    await play(await song(untrue, burial, "Archangel"));

    const artist = await read<{ name: string; songs: { title: string }[]; albums: Album[] }>(`/web/artists/${burial}`);

    expect(artist.name).toBe("Burial");
    expect(artist.songs.map(({ title }) => title)).toEqual(["Archangel", "Distant Lights"]);
    expect(artist.albums.map(({ title }) => title)).toEqual(["Untrue", "Burial"]);
  });

  it("includes an album of someone else's that the artist sings on", async () => {
    const various = await createArtist(listener, "Various");
    const burial = await createArtist(listener, "Burial");
    const compilation = await createAlbum(listener, various, "Hyperdub 5");
    await song(compilation, burial, "Fostercare");

    const artist = await read<{ albums: Album[] }>(`/web/artists/${burial}`);

    expect(artist.albums.map(({ title }) => title)).toEqual(["Hyperdub 5"]);
  });

  it("answers a podcast's episodes newest first", async () => {
    const show = await createArtist(listener, "Song Exploder", "podcast");
    const feed = await createAlbum(listener, show, "Song Exploder");
    await play(await song(feed, show, "Older", { created_at: "2026-11-01 08:00:00.000000" }));
    await song(feed, show, "Newer", { created_at: "2026-11-02 08:00:00.000000" });

    const { songs } = await read<{ songs: { title: string }[] }>(`/web/artists/${show}`);

    expect(songs.map(({ title }) => title)).toEqual(["Newer", "Older"]);
  });

  it("answers 404 for someone else's artist", async () => {
    const theirs = await createArtist(await createUser("someone@example.com", "x"), "Theirs");

    expect((await open(`/web/artists/${theirs}`, await signedIn())).status).toBe(404);
  });
});

describe("GET /web/albums", () => {
  it("lists the visitor's albums, A to Z, with what a tile shows", async () => {
    const burial = await createArtist(listener, "Burial");
    const untrue = await createAlbum(listener, burial, "Untrue", { year: 2007 });
    const antidawn = await createAlbum(listener, burial, "antidawn");
    const untrueCover = await cover(untrue);
    await song(untrue, burial, "Archangel");
    await song(untrue, burial, "Near Dark");
    await song(antidawn, burial, "Shadow Paradise");

    expect(await albums()).toEqual([
      expect.objectContaining({ id: antidawn, title: "antidawn", songs_count: 1, cover_id: null }),
      {
        id: untrue,
        title: "Untrue",
        artist: "Burial",
        artist_id: burial,
        year: 2007,
        songs_count: 2,
        added_at: "2026-12-01 10:00:00.000000",
        cover_id: untrueCover,
      },
    ]);
  });

  it("leaves out empty albums and podcasts", async () => {
    const burial = await createArtist(listener, "Burial");
    await createAlbum(listener, burial, "Empty");
    const show = await createArtist(listener, "Song Exploder", "podcast");
    await song(await createAlbum(listener, show, "Song Exploder"), show, "Episode");

    expect(await albums()).toEqual([]);
  });
});

describe("GET /web/albums/:id", () => {
  it("answers the album's songs by disc and number", async () => {
    const burial = await createArtist(listener, "Burial");
    const untrue = await createAlbum(listener, burial, "Untrue", { year: 2007 });
    await song(untrue, burial, "disc 2, 1", { disc_number: 2, track_number: 1 });
    await song(untrue, burial, "2", { track_number: 2 });
    await song(untrue, burial, "1", { disc_number: 1, track_number: 1 });
    await song(untrue, burial, "unnumbered");

    const album = await read<{ title: string; artist: string; year: number; songs: { title: string }[] }>(
      `/web/albums/${untrue}`,
    );

    expect([album.title, album.artist, album.year]).toEqual(["Untrue", "Burial", 2007]);
    expect(album.songs.map(({ title }) => title)).toEqual(["1", "2", "unnumbered", "disc 2, 1"]);
  });

  it("answers 404 for someone else's album", async () => {
    const someone = await createUser("someone@example.com", "x");
    const theirs = await createAlbum(someone, await createArtist(someone, "Theirs"), "Theirs");

    expect((await open(`/web/albums/${theirs}`, await signedIn())).status).toBe(404);
  });
});
