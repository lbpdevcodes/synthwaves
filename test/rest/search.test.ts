import { beforeEach, describe, expect, it } from "vitest";
import { createAlbum, createArtist, createTrack, createUser, favorite, resetLibrary, tag } from "../support/library";
import { getJson } from "../support/rest";
import { createListener } from "../support/subsonic";

let listener: number;
let burial: number;
let untrue: number;
let archangel: number;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
  burial = await createArtist(listener, "Burial");
  untrue = await createAlbum(listener, burial, "Untrue", { genre: "Garage", year: 2007 });
  archangel = await createTrack(listener, untrue, burial, "Archangel", { duration: 238.5 });
});

type Found = { artists: { name: string }[]; albums: { title: string }[]; tracks: { title: string }[] };

const found = (body: Found) => [
  body.artists.map((artist) => artist.name),
  body.albums.map((album) => album.title),
  body.tracks.map((track) => track.title),
];

const search = async (params: Record<string, string>) =>
  (await getJson(`/api/v1/search?${new URLSearchParams(params)}`)).body as Found;

describe("GET /api/v1/search", () => {
  it("answers 422 without a q", async () => {
    for (const query of ["", "?q=", "?q=%20"])
      expect(await getJson(`/api/v1/search${query}`)).toEqual({
        status: 422,
        type: "application/json; charset=utf-8",
        body: { error: "q parameter required" },
      });
  });

  it("finds the user's artists, albums and tracks whose name or title holds q", async () => {
    const stranger = await createUser("stranger@example.com", "secret");
    await createArtist(stranger, "Burial Too");

    const { status, body } = await getJson("/api/v1/search?q=u");

    expect(status).toBe(200);
    expect(JSON.stringify(body)).toBe(
      JSON.stringify({
        artists: [{ id: burial, category: "music", name: "Burial" }],
        albums: [{ id: untrue, artist: { id: burial, name: "Burial" }, genre: "Garage", title: "Untrue", year: 2007 }],
        tracks: [],
      }),
    );
    expect(JSON.stringify((await getJson("/api/v1/search?q=arch")).body.tracks)).toBe(
      JSON.stringify([
        {
          id: archangel,
          album: { id: untrue, title: "Untrue" },
          artist: { id: burial, name: "Burial" },
          duration: 238.5,
          title: "Archangel",
        },
      ]),
    );
  });

  it("searches only the types asked for, and none when the types are junk", async () => {
    await createTrack(listener, untrue, burial, "Burial Theme");

    expect(found(await search({ q: "burial", types: "track, album" }))).toEqual([[], [], ["Burial Theme"]]);
    expect(found(await search({ q: "burial", types: "song" }))).toEqual([[], [], []]);
    expect(found(await search({ q: "burial", types: "" }))).toEqual([["Burial"], [], ["Burial Theme"]]);
  });

  it("answers at most limit of each, up to 50, none for 0, and every match for a negative limit", async () => {
    for (const title of ["Near Dark", "Dark Angel", "Darkness"]) await createTrack(listener, untrue, burial, title);

    expect((await search({ q: "dark", limit: "2" })).tracks).toHaveLength(2);
    expect((await search({ q: "dark", limit: "abc" })).tracks).toHaveLength(0);
    expect((await search({ q: "dark", limit: "-1" })).tracks).toHaveLength(3);
  });

  it("keeps a category's artists, albums and tracks only when one is given", async () => {
    const show = await createArtist(listener, "Untrue Stories", "podcast");
    await createTrack(listener, await createAlbum(listener, show, "Untrue Season"), show, "Untrue Pilot");

    expect(found(await search({ q: "untrue" }))).toEqual([
      ["Untrue Stories"],
      ["Untrue", "Untrue Season"],
      ["Untrue Pilot"],
    ]);
    expect(found(await search({ q: "untrue", category: "podcast" }))).toEqual([
      ["Untrue Stories"],
      ["Untrue Season"],
      ["Untrue Pilot"],
    ]);
  });

  it("narrows albums and tracks by the album's genre and years, an empty year counting as 0", async () => {
    const kode9 = await createArtist(listener, "Kode9");
    const memories = await createAlbum(listener, kode9, "Memories", { genre: "Dubstep", year: 2006 });
    await createTrack(listener, memories, kode9, "Mem Track");

    expect(found(await search({ q: "m", genre: "Dubstep" }))).toEqual([[], ["Memories"], ["Mem Track"]]);
    expect(found(await search({ q: "e", types: "album", year_from: "2007" }))).toEqual([[], ["Untrue"], []]);
    expect(found(await search({ q: "e", types: "album", year_to: "" }))).toEqual([[], [], []]);
  });

  it("keeps only favorites when asked", async () => {
    await createTrack(listener, untrue, burial, "Archangel Remix");
    await favorite(listener, "Track", archangel, "2026-11-01 10:00:00.000000");

    expect(found(await search({ q: "archangel", favorites_only: "1" }))).toEqual([[], [], ["Archangel"]]);
    expect(found(await search({ q: "archangel", favorites_only: "true" }))[2]).toHaveLength(2);
  });

  it("keeps tracks tagged with any of the tags, whatever their case", async () => {
    const remix = await createTrack(listener, untrue, burial, "Archangel Remix");
    await tag(listener, { type: "Track", id: remix }, "remix");

    expect(found(await search({ q: "archangel", tags: " REMIX ,other" }))).toEqual([[], [], ["Archangel Remix"]]);
    expect(found(await search({ q: "archangel", tags: "," }))[2]).toHaveLength(2);
  });

  it("downcases the tags as Ruby does, with no final sigma", async () => {
    await tag(listener, { type: "Track", id: archangel }, "σασ");

    expect(found(await search({ q: "archangel", tags: "ΣΑΣ" }))[2]).toEqual(["Archangel"]);
  });
});
