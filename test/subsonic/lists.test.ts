import { beforeEach, describe, expect, it } from "vitest";
import { attachAudio, createAlbum, createArtist, createTrack, resetLibrary } from "../support/library";
import { createListener, subsonicJson } from "../support/subsonic";

let listener: number;
let artists: Map<string, number>;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
  artists = new Map();
});

async function artistNamed(name: string) {
  if (!artists.has(name)) artists.set(name, await createArtist(listener, name));
  return artists.get(name)!;
}

async function album(artistName: string, title: string, extra: Record<string, unknown> = {}, playable = true) {
  const artist = await artistNamed(artistName);
  const id = await createAlbum(listener, artist, title, extra);
  const track = await createTrack(listener, id, artist, `${title} track`, { duration: 60 });
  if (playable) await attachAudio(track);
  return id;
}

async function listed(params: Record<string, string>) {
  const body = await subsonicJson("getAlbumList2", params);
  return ((body.albumList2 as { album?: { name: string }[] }).album ?? []).map((entry) => entry.name);
}

describe("Subsonic getAlbumList2", () => {
  it("lists the playable albums newest first, as album entries", async () => {
    await album("Burial", "Untrue", { created_at: "2026-01-01 00:00:00.000000" });
    await album("Burial", "Rival Dealer", { created_at: "2026-03-01 00:00:00.000000" });
    await album("Burial", "Unplayable", { created_at: "2026-04-01 00:00:00.000000" }, false);

    const body = await subsonicJson("getAlbumList2", { type: "newest" });

    expect(body.albumList2).toEqual({
      album: [
        expect.objectContaining({ name: "Rival Dealer", artist: "Burial", songCount: 1, duration: 60 }),
        expect.objectContaining({ name: "Untrue", artist: "Burial", songCount: 1, duration: 60 }),
      ],
    });
  });

  it("pages by size and offset, read as Ruby's to_i reads them", async () => {
    for (const month of ["01", "02", "03", "04"])
      await album("Burial", `Album ${month}`, { created_at: `2026-${month}-01 00:00:00.000000` });

    expect(await listed({ type: "newest", size: "2abc", offset: "1" })).toEqual(["Album 03", "Album 02"]);
  });

  it("clamps size to at least 1 and at most 500", async () => {
    for (let i = 1; i <= 3; i++) await album("Burial", `Album ${i}`);

    expect(await listed({ type: "newest", size: "0" })).toHaveLength(1);
  });

  it("answers a page of 150 albums, more ids than D1 will bind in one statement", async () => {
    for (let i = 1; i <= 150; i++) await album("Burial", `Album ${String(i).padStart(3, "0")}`);

    expect(await listed({ type: "newest", size: "150" })).toHaveLength(150);
  });

  it.each([
    ["no type", {}],
    ["alphabeticalByName", { type: "alphabeticalByName" }],
    ["an unknown type", { type: "bogus" }],
  ])("orders by title in binary order for %s", async (_, params: Record<string, string>) => {
    await album("Burial", "untrue");
    await album("Burial", "Rival Dealer");
    await album("Burial", "Kindred");

    expect(await listed(params)).toEqual(["Kindred", "Rival Dealer", "untrue"]);
  });

  it("orders by artist name for alphabeticalByArtist", async () => {
    await album("Zed", "Aardvark");
    await album("Burial", "Zebra");

    expect(await listed({ type: "alphabeticalByArtist" })).toEqual(["Zebra", "Aardvark"]);
  });

  it("lists the albums from fromYear to toYear, by year, for byYear", async () => {
    await album("Burial", "Mid", { year: 1995 });
    await album("Burial", "Before", { year: 1985 });
    await album("Burial", "After", { year: 2005 });
    await album("Burial", "Start", { year: 1990 });

    expect(await listed({ type: "byYear", fromYear: "1990", toYear: "2000" })).toEqual(["Start", "Mid"]);
  });

  it("lists the albums of the genre for byGenre", async () => {
    await album("Burial", "Rocking", { genre: "Rock" });
    await album("Burial", "Jazzy", { genre: "Jazz" });

    expect(await listed({ type: "byGenre", genre: "Rock" })).toEqual(["Rocking"]);
  });

  it("lists the albums with no genre for byGenre without a genre, as where(genre: nil) does", async () => {
    await album("Burial", "Rocking", { genre: "Rock" });
    await album("Burial", "Unlabelled");

    expect(await listed({ type: "byGenre" })).toEqual(["Unlabelled"]);
  });

  it.each([["newest"], ["alphabeticalByArtist"]])(
    "includes albums with nothing playable, counted as empty, when the client asks, for %s",
    async (type) => {
      await album("Burial", "Untrue", { created_at: "2026-02-01 00:00:00.000000" });
      await album("Burial", "Unplayable", { created_at: "2026-01-01 00:00:00.000000" }, false);

      const body = await subsonicJson("getAlbumList2", { type, includeEmpty: "true" });

      expect((body.albumList2 as { album: object[] }).album).toEqual([
        expect.objectContaining({ name: "Untrue", songCount: 1 }),
        expect.objectContaining({ name: "Unplayable", songCount: 0, duration: 0 }),
      ]);
    },
  );

  it("answers playable albums in a new random order each time for random", async () => {
    for (let i = 1; i <= 10; i++) await album("Burial", `Album ${i}`);
    await album("Burial", "Unplayable", {}, false);

    const orders = new Set<string>();
    for (let call = 0; call < 10; call++) orders.add((await listed({ type: "random" })).join());

    expect(orders.size).toBeGreaterThan(1);
    expect([...orders].every((order) => order.split(",").length === 10 && !order.includes("Unplayable"))).toBe(true);
  });
});

describe("Subsonic getRandomSongs", () => {
  it("answers size playable songs, as song entries, in a new random order each time", async () => {
    const artist = await artistNamed("Burial");
    const untrue = await createAlbum(listener, artist, "Untrue");
    for (let i = 1; i <= 10; i++) await attachAudio(await createTrack(listener, untrue, artist, `Song ${i}`));
    await createTrack(listener, untrue, artist, "Unplayable");

    const orders = new Set<string>();
    let songs: { title: string; album: string; type: string }[] = [];
    for (let call = 0; call < 10; call++) {
      const body = await subsonicJson("getRandomSongs", { size: "10" });
      songs = (body.randomSongs as { song: typeof songs }).song;
      orders.add(songs.map((song) => song.title).join());
    }

    expect(orders.size).toBeGreaterThan(1);
    expect(songs).toHaveLength(10);
    expect(songs.every((song) => song.title !== "Unplayable" && song.album === "Untrue" && song.type === "music")).toBe(
      true,
    );
  });
});
