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
  resetLibrary,
  saveShuffle,
} from "../support/library";
import { arrange } from "../../src/subsonic/smart-playlist-shuffle";
import { LISTENER, createListener, subsonicJson } from "../support/subsonic";

let listener: number;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
});

const createUserNamed = (email: string) => createUser(email, "secret");

async function playableTrack(
  albumId: number,
  artistId: number,
  title: string,
  duration: number | null = 100,
  extra: Record<string, unknown> = {},
) {
  const id = await createTrack(listener, albumId, artistId, title, { duration, ...extra });
  await attachAudio(id);
  return id;
}

describe("Subsonic getPlaylists", () => {
  it("lists All Tracks, Podcasts and Favorites first, then each stored playlist with its playable songs counted", async () => {
    const burial = await createArtist(listener, "Burial");
    const untrue = await createAlbum(listener, burial, "Untrue");
    const archangel = await playableTrack(untrue, burial, "Archangel", 238.6);
    const ghost = await createTrack(listener, untrue, burial, "Ghost Hardware");
    const night = await createPlaylist(listener, "Night Bus");
    await addToPlaylist(night, archangel, 1);
    await addToPlaylist(night, ghost, 2);

    const body = await subsonicJson("getPlaylists");

    const owner = LISTENER.email;
    expect((body.playlists as { playlist: unknown[] }).playlist).toEqual([
      { id: "all", name: "All Tracks", songCount: 1, duration: 238, owner, public: false },
      { id: "podcasts", name: "Podcasts", songCount: 0, duration: 0, owner, public: false },
      { id: "favorites", name: "Favorites", songCount: 0, duration: 0, owner, public: false },
      { id: String(night), name: "Night Bus", songCount: 1, duration: 238, owner, public: false },
    ]);
  });
});

describe("Subsonic getPlaylist", () => {
  it("answers a stored playlist with its playable songs in saved order", async () => {
    const burial = await createArtist(listener, "Burial");
    const untrue = await createAlbum(listener, burial, "Untrue");
    const archangel = await playableTrack(untrue, burial, "Archangel");
    const etched = await playableTrack(untrue, burial, "Etched Headplate");
    const ghost = await createTrack(listener, untrue, burial, "Ghost Hardware");
    const night = await createPlaylist(listener, "Night Bus");
    await addToPlaylist(night, etched, 1);
    await addToPlaylist(night, ghost, 2);
    await addToPlaylist(night, archangel, 3);

    const body = await subsonicJson("getPlaylist", { id: String(night) });

    const playlist = body.playlist as { name: string; songCount: number; entry: { title: string }[] };
    expect(playlist).toMatchObject({ id: String(night), name: "Night Bus", songCount: 2 });
    expect(playlist.entry.map((song) => song.title)).toEqual(["Etched Headplate", "Archangel"]);
  });

  it("answers error 70 for another user's playlist, an unknown id and no id", async () => {
    const stranger = await createUserNamed("stranger@example.com");
    const theirs = await createPlaylist(stranger, "Theirs");

    const cases: Record<string, string>[] = [{ id: String(theirs) }, { id: "999999" }, { id: "All" }, {}];
    for (const params of cases)
      expect((await subsonicJson("getPlaylist", params)).error).toEqual({ code: 70, message: "Playlist not found" });
  });
});

describe("Subsonic getPlaylist all", () => {
  it("answers the playable music by title, then by id", async () => {
    const burial = await createArtist(listener, "Burial");
    const show = await createArtist(listener, "A Show", "podcast");
    const untrue = await createAlbum(listener, burial, "Untrue");
    const episodes = await createAlbum(listener, show, "Episodes");
    const firstIntro = await playableTrack(untrue, burial, "Intro");
    await playableTrack(untrue, burial, "Archangel");
    const secondIntro = await playableTrack(untrue, burial, "Intro");
    await createTrack(listener, untrue, burial, "Aaa Unplayable");
    await playableTrack(episodes, show, "Aaa Episode");

    const entry = await playlistEntries("all");

    expect(entry.map((song) => [song.title, song.id])).toEqual([
      ["Archangel", expect.any(String)],
      ["Intro", String(firstIntro)],
      ["Intro", String(secondIntro)],
    ]);
  });

  it("lists a song with two audio files once, but counts it twice, as Rails does", async () => {
    const burial = await createArtist(listener, "Burial");
    const untrue = await createAlbum(listener, burial, "Untrue");
    const archangel = await playableTrack(untrue, burial, "Archangel", 200);
    await attachAudio(archangel, "a-second-upload");

    const body = await subsonicJson("getPlaylist", { id: "all" });

    expect(body.playlist).toMatchObject({ songCount: 2, duration: 400, entry: [{ title: "Archangel" }] });
  });
});

async function playlistEntries(id: string) {
  const body = await subsonicJson("getPlaylist", { id });
  return (body.playlist as { entry: { id: string; title: string }[] }).entry;
}

describe("Subsonic getPlaylist podcasts", () => {
  it("answers each show's five newest playable episodes, newest first", async () => {
    const show = await createArtist(listener, "A Show", "podcast");
    const episodes = await createAlbum(listener, show, "Episodes");
    for (let day = 1; day <= 7; day++)
      await playableTrack(episodes, show, `Day ${day}`, 60, { created_at: `2026-12-0${day} 10:00:00.000000` });
    const other = await createArtist(listener, "Another Show", "podcast");
    const otherEpisodes = await createAlbum(listener, other, "More");
    await playableTrack(otherEpisodes, other, "Other", 60, { created_at: "2026-12-04 12:00:00.000000" });

    const entry = await playlistEntries("podcasts");

    expect(entry.map((song) => song.title)).toEqual(["Day 7", "Day 6", "Day 5", "Other", "Day 4", "Day 3"]);
  });
});

describe("Subsonic getPlaylist favorites", () => {
  it("answers the favorited playable songs, newest favorite first", async () => {
    const burial = await createArtist(listener, "Burial");
    const untrue = await createAlbum(listener, burial, "Untrue");
    const archangel = await playableTrack(untrue, burial, "Archangel");
    const etched = await playableTrack(untrue, burial, "Etched Headplate");
    const ghost = await createTrack(listener, untrue, burial, "Ghost Hardware");
    await favorite(listener, "Track", archangel, "2026-12-01 10:00:00.000000");
    await favorite(listener, "Track", etched, "2026-12-02 10:00:00.000000");
    await favorite(listener, "Track", ghost, "2026-12-03 10:00:00.000000");

    const entry = await playlistEntries("favorites");

    expect(entry.map((song) => song.title)).toEqual(["Etched Headplate", "Archangel"]);
  });

  it("answers in the order of the user's saved Shuffle", async () => {
    const burial = await createArtist(listener, "Burial");
    const untrue = await createAlbum(listener, burial, "Untrue");
    const ids: number[] = [];
    for (let i = 1; i <= 6; i++) {
      ids.push(await playableTrack(untrue, burial, `Song ${i}`));
      await favorite(listener, "Track", ids.at(-1)!, `2026-12-0${i} 10:00:00.000000`);
    }
    await saveShuffle(listener, "favorites", 42);

    const entry = await playlistEntries("favorites");

    expect(entry.map((song) => Number(song.id))).toEqual(arrange(ids, 42));
    expect(arrange(ids, 42)).not.toEqual(ids.toReversed());
  });
});
