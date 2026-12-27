import { beforeEach, describe, expect, it } from "vitest";
import { attachAudio, createAlbum, createArtist, createTrack, favorite, resetLibrary } from "../support/library";
import { createListener, subsonicJson } from "../support/subsonic";

let listener: number;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
});

async function starred() {
  return (await subsonicJson("getStarred2")).starred2 as {
    artist?: Record<string, unknown>[];
    album?: Record<string, unknown>[];
    song?: Record<string, unknown>[];
  };
}

describe("Subsonic getStarred2", () => {
  it("lists starred artists in id order, with all their albums counted and when they were starred", async () => {
    const burial = await createArtist(listener, "Burial");
    const bloc = await createArtist(listener, "Bloc Party");
    await createAlbum(listener, burial, "Untrue");
    await createAlbum(listener, burial, "Rival Dealer");
    await favorite(listener, "Artist", bloc, "2026-12-01 10:00:00.000000");
    await favorite(listener, "Artist", burial, "2026-12-02 10:00:00.500000");

    const result = await starred();

    expect(result.artist).toEqual([
      { id: String(burial), name: "Burial", albumCount: 2, starred: "2026-12-02T10:00:00Z" },
      { id: String(bloc), name: "Bloc Party", albumCount: 0, starred: "2026-12-01T10:00:00Z" },
    ]);
  });

  it("lists starred albums as album entries, with when they were starred", async () => {
    const burial = await createArtist(listener, "Burial");
    const untrue = await createAlbum(listener, burial, "Untrue");
    const archangel = await createTrack(listener, untrue, burial, "Archangel", { duration: 238 });
    await attachAudio(archangel);
    await favorite(listener, "Album", untrue, "2026-12-01 10:00:00.000000");

    const result = await starred();

    expect(result.album).toEqual([
      expect.objectContaining({ id: String(untrue), name: "Untrue", songCount: 1, starred: "2026-12-01T10:00:00Z" }),
    ]);
  });

  it("lists starred playable songs as song entries, with when they were starred", async () => {
    const burial = await createArtist(listener, "Burial");
    const untrue = await createAlbum(listener, burial, "Untrue");
    const archangel = await createTrack(listener, untrue, burial, "Archangel");
    const ghost = await createTrack(listener, untrue, burial, "Ghost Hardware");
    await attachAudio(archangel);
    await favorite(listener, "Track", ghost, "2026-12-01 10:00:00.000000");
    await favorite(listener, "Track", archangel, "2026-12-02 10:00:00.000000");

    const result = await starred();

    expect(result.song).toEqual([
      expect.objectContaining({ id: String(archangel), title: "Archangel", starred: "2026-12-02T10:00:00Z" }),
    ]);
  });

  it("skips a favorite whose artist, album or song is gone", async () => {
    for (const type of ["Artist", "Album", "Track"])
      await favorite(listener, type, 999999, "2026-12-01 10:00:00.000000");

    const result = await starred();

    expect([result.artist, result.album, result.song]).toEqual([[], [], []]);
  });
});
