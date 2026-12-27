import { beforeEach, describe, expect, it } from "vitest";
import { createAlbum, createArtist, createUser, resetLibrary } from "../support/library";
import { createListener, subsonicJson } from "../support/subsonic";

let listener: number;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
});

describe("Subsonic getIndexes", () => {
  it("groups the artists by their upcased first character, in binary name order", async () => {
    const [zed, lower, upper, accent] = [
      await createArtist(listener, "Zed"),
      await createArtist(listener, "abba"),
      await createArtist(listener, "ABBA"),
      await createArtist(listener, "élan"),
    ];

    const body = await subsonicJson("getIndexes");

    expect(body.indexes).toEqual({
      index: [
        {
          name: "A",
          artist: [
            { id: String(upper), name: "ABBA" },
            { id: String(lower), name: "abba" },
          ],
        },
        { name: "Z", artist: [{ id: String(zed), name: "Zed" }] },
        { name: "É", artist: [{ id: String(accent), name: "élan" }] },
      ],
    });
  });

  it("leaves out other users' artists", async () => {
    const other = await createUser("other@example.com", "other-password");
    await createArtist(other, "Not Mine");
    const mine = await createArtist(listener, "Mine");

    const body = await subsonicJson("getIndexes");

    expect(body.indexes).toEqual({ index: [{ name: "M", artist: [{ id: String(mine), name: "Mine" }] }] });
  });
});

describe("Subsonic getArtists", () => {
  it("indexes the artists as getIndexes does, counting every album each one has", async () => {
    const both = await createArtist(listener, "Boards of Canada");
    const none = await createArtist(listener, "Burial");
    await createAlbum(listener, both, "Geogaddi");
    await createAlbum(listener, both, "Tomorrow's Harvest");

    const body = await subsonicJson("getArtists");

    expect(body.artists).toEqual({
      index: [
        {
          name: "B",
          artist: [
            { id: String(both), name: "Boards of Canada", albumCount: 2 },
            { id: String(none), name: "Burial", albumCount: 0 },
          ],
        },
      ],
    });
  });
});
