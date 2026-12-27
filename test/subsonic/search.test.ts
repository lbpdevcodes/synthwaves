import { beforeEach, describe, expect, it } from "vitest";
import { attachAudio, createAlbum, createArtist, createTrack, resetLibrary } from "../support/library";
import { createListener, subsonicJson } from "../support/subsonic";

let listener: number;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
});

async function search(params: Record<string, string>) {
  return (await subsonicJson("search3", params)).searchResult3 as {
    artist?: { name: string; albumCount: number }[];
    album?: { name: string }[];
    song?: { title: string }[];
  };
}

describe("Subsonic search3", () => {
  it("finds the artists whose name contains the query, ignoring case, with all their albums counted", async () => {
    const bloc = await createArtist(listener, "Bloc Party");
    await createAlbum(listener, bloc, "Silent Alarm");
    await createAlbum(listener, bloc, "Intimacy");
    await createArtist(listener, "Burial");

    const result = await search({ query: "PARTY" });

    expect(result.artist).toEqual([{ id: String(bloc), name: "Bloc Party", albumCount: 2 }]);
  });

  it("finds the playable albums whose title contains the query, as album entries", async () => {
    const burial = await createArtist(listener, "Burial");
    const untrue = await createAlbum(listener, burial, "Untrue");
    await attachAudio(await createTrack(listener, untrue, burial, "Archangel", { duration: 238 }));
    await createAlbum(listener, burial, "True Unplayable");

    const result = await search({ query: "true" });

    expect(result.album).toEqual([expect.objectContaining({ id: String(untrue), name: "Untrue", songCount: 1 })]);
  });

  it("finds the playable songs whose title contains the query, as song entries", async () => {
    const burial = await createArtist(listener, "Burial");
    const untrue = await createAlbum(listener, burial, "Untrue");
    const archangel = await createTrack(listener, untrue, burial, "Archangel");
    await attachAudio(archangel);
    await createTrack(listener, untrue, burial, "Angel Unplayable");

    const result = await search({ query: "angel" });

    expect(result.song).toEqual([
      expect.objectContaining({ id: String(archangel), title: "Archangel", album: "Untrue" }),
    ]);
  });

  it("answers at most 20 of a kind by default, or the count asked for", async () => {
    for (let i = 10; i <= 30; i++) await createArtist(listener, `Artist ${i}`);

    expect((await search({ query: "artist" })).artist).toHaveLength(20);
    expect((await search({ query: "artist", artistCount: "2" })).artist).toHaveLength(2);
  });

  it("reads a count as Ruby's to_i: a negative one means no limit, a word means none", async () => {
    for (let i = 10; i <= 30; i++) await createArtist(listener, `Artist ${i}`);

    expect((await search({ query: "artist", artistCount: "-1" })).artist).toHaveLength(21);
    expect((await search({ query: "artist", artistCount: "abc" })).artist).toEqual([]);
  });

  // Rails writes its values into the SQL, and with a literal LIKE pattern SQLite plans the eager
  // load from the album ids; a bound pattern plans it from the attachments, by track id instead.
  it("lists the matching albums in album id order, as Rails' literal statement plans it", async () => {
    const burial = await createArtist(listener, "Burial");
    const older = await createAlbum(listener, burial, "Love One");
    const newer = await createAlbum(listener, burial, "Love Two");
    const early = await createTrack(listener, newer, burial, "Early");
    const late = await createTrack(listener, older, burial, "Late");
    await attachAudio(early);
    await attachAudio(late);

    const result = await search({ query: "love", albumCount: "2" });

    expect(result.album?.map((album) => album.name)).toEqual(["Love One", "Love Two"]);
  });
});
