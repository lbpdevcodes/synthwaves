import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import {
  attachAudio,
  createAlbum,
  createArtist,
  createFolder,
  createPlaylist,
  createTrack,
  createUser,
  createVideo,
  favorite,
  recordPlay,
  resetLibrary,
  savePosition,
} from "../support/library";
import { createVisitor, open, read, send, signedIn } from "../support/web";

let listener: number;

beforeEach(async () => {
  await resetLibrary();
  listener = await createVisitor();
});

interface Song {
  id: number;
  title: string;
}
const titles = (songs: Song[]) => songs.map(({ title }) => title);

async function createSong(
  title: string,
  { by = "Burial", on = "Untrue", audio = true, podcast = false, user = 0 } = {},
) {
  const owner = user || listener;
  const artist = await createArtist(owner, `${by}`, podcast ? "podcast" : "music", {});
  const track = await createTrack(owner, await createAlbum(owner, artist, on), artist, title);
  if (audio) await attachAudio(track);
  return track;
}

const daysAgo = (days: number) =>
  new Date(Date.now() - days * 86_400_000).toISOString().replace("T", " ").replace("Z", "000");

describe("GET /web/home", () => {
  const home = () => read<{ recent_songs: Song[]; top_songs: Song[] }>("/web/home");

  it("lists the songs played last, each once, latest first", async () => {
    const first = await createSong("first", { by: "a" });
    const second = await createSong("second", { by: "b" });
    await recordPlay(listener, first, daysAgo(3));
    await recordPlay(listener, second, daysAgo(2));
    await recordPlay(listener, first, daysAgo(1));

    expect(titles((await home()).recent_songs)).toEqual(["first", "second"]);
  });

  it("lists the songs played most in the last 90 days", async () => {
    const once = await createSong("once", { by: "a" });
    const twice = await createSong("twice", { by: "b" });
    const longAgo = await createSong("long ago", { by: "c" });
    await recordPlay(listener, once, daysAgo(1));
    for (const days of [5, 6]) await recordPlay(listener, twice, daysAgo(days));
    for (const days of [100, 101, 102]) await recordPlay(listener, longAgo, daysAgo(days));

    expect(titles((await home()).top_songs)).toEqual(["twice", "once"]);
  });

  it("offers the videos left part way", async () => {
    await savePosition(listener, await createVideo(listener, "Dune", { duration: 6000 }), 3000);

    expect((await read<{ continuing: Song[] }>("/web/home")).continuing.map(({ title }) => title)).toEqual(["Dune"]);
  });

  it("leaves out a song with no audio, which would play nothing", async () => {
    await recordPlay(listener, await createSong("silent", { audio: false }), daysAgo(1));

    expect(await home()).toMatchObject({ recent_songs: [], top_songs: [] });
  });
});

describe("GET /web/shuffle", () => {
  it("answers playable music from the visitor's whole library", async () => {
    await createSong("mine", { by: "a" });
    await createSong("silent", { by: "b", audio: false });
    await createSong("episode", { by: "c", podcast: true });
    await createSong("theirs", { user: await createUser("someone@example.com", "x") });

    expect(titles((await read<{ songs: Song[] }>("/web/shuffle")).songs)).toEqual(["mine"]);
  });
});

describe("GET /web/search", () => {
  interface Found {
    artists: { name: string }[];
    albums: { title: string }[];
    playlists: { name: string }[];
    songs: Song[];
  }
  const search = (q: string) => read<Found>(`/web/search?q=${encodeURIComponent(q)}`);

  it("finds artists, albums, playlists and songs by a part of the name, in any case", async () => {
    await createSong("Night Drive", { by: "Midnight", on: "Nightfall" });
    await createPlaylist(listener, "Late nights");

    const found = await search("NIGHT");

    expect(found.artists.map(({ name }) => name)).toEqual(["Midnight"]);
    expect(found.albums.map(({ title }) => title)).toEqual(["Nightfall"]);
    expect(found.playlists.map(({ name }) => name)).toEqual(["Late nights"]);
    expect(titles(found.songs)).toEqual(["Night Drive"]);
  });

  it("finds shows and videos", async () => {
    const show = await createFolder(listener, "South Park");
    await createVideo(listener, "Cartman", { video_type: "tv", folder_id: show });
    await createVideo(listener, "South Pacific", { video_type: "movie" });

    const found = await read<{ folders: { name: string }[]; videos: { title: string }[] }>("/web/search?q=south");

    expect(found.folders.map(({ name }) => name)).toEqual(["South Park"]);
    expect(found.videos.map(({ title }) => title)).toEqual(["South Pacific"]);
  });

  it("finds a song by words from its title and its artist together", async () => {
    await createSong("Archangel", { by: "Burial" });
    await createSong("Archangel", { by: "Someone Else", on: "Other" });

    expect((await search("burial arch")).songs).toHaveLength(1);
  });

  it("puts a title that starts with the words first, then the song played most", async () => {
    const played = await createSong("The Sun", { by: "a" });
    await createSong("A Sun", { by: "b" });
    await createSong("Sun King", { by: "c" });
    await recordPlay(listener, played, daysAgo(1));

    expect(titles((await search("sun")).songs)).toEqual(["Sun King", "The Sun", "A Sun"]);
  });

  it("takes % and _ as themselves, and a long search whole", async () => {
    await createSong("100% Pure", { by: "a" });
    await createSong("100 Miles", { by: "b" });

    expect(titles((await search("100%")).songs)).toEqual(["100% Pure"]);
    expect((await search("a very long search ".repeat(10))).songs).toEqual([]);
  });

  it("finds nothing for a blank search, and nothing of someone else's", async () => {
    await createSong("Archangel", { user: await createUser("someone@example.com", "x") });
    const nothing = { artists: [], albums: [], playlists: [], songs: [], folders: [], videos: [] };

    expect(await search("  ")).toEqual(nothing);
    expect(await search("archangel")).toEqual(nothing);
  });
});

describe("/web/favorites", () => {
  const favorites = async () => (await read<{ track_ids: number[] }>("/web/favorites")).track_ids;

  it("lists the visitor's favorite songs", async () => {
    const track = await createSong("a");
    await favorite(listener, "Track", track, daysAgo(1));
    await favorite(listener, "Album", 99, daysAgo(1));

    expect(await favorites()).toEqual([track]);
  });

  it("adds a song once, however often it is tapped", async () => {
    const track = await createSong("a");

    expect((await send("PUT", `/web/favorites/${track}`)).status).toBe(204);
    expect((await send("PUT", `/web/favorites/${track}`)).status).toBe(204);

    expect(await favorites()).toEqual([track]);
  });

  it("removes a song", async () => {
    const track = await createSong("a");
    await favorite(listener, "Track", track, daysAgo(1));

    expect((await send("DELETE", `/web/favorites/${track}`)).status).toBe(204);

    expect(await favorites()).toEqual([]);
  });

  it("answers 404 for someone else's song, adding nothing", async () => {
    const theirs = await createSong("a", { user: await createUser("someone@example.com", "x") });

    expect((await send("PUT", `/web/favorites/${theirs}`)).status).toBe(404);
    expect(await env.DB.prepare(`SELECT count(*) AS n FROM favorites`).first("n")).toBe(0);
  });

  it("refuses a form from another site", async () => {
    const track = await createSong("a");

    const response = await open(`/web/favorites/${track}`, await signedIn(), {
      method: "PUT",
      headers: { origin: "https://evil.example", "content-type": "text/plain" },
    });

    expect(response.status).toBe(403);
  });
});
