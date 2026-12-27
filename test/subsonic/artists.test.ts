import { beforeEach, describe, expect, it } from "vitest";
import { attachAudio, createAlbum, createArtist, createTrack, resetLibrary } from "../support/library";
import { createListener, subsonicJson } from "../support/subsonic";

let listener: number;
let artist: number;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
  artist = await createArtist(listener, "Burial");
});

async function playableTrack(album: number, title: string) {
  const track = await createTrack(listener, album, artist, title, { duration: 60 });
  await attachAudio(track);
  return track;
}

const albumNames = (body: Record<string, unknown>) =>
  ((body.artist as { album: { name: string }[] }).album ?? []).map((album) => album.name);

describe("Subsonic getArtist", () => {
  it("lists the albums with a playable song, in the order of their first playable song, as Rails' query plan does", async () => {
    const older = await createAlbum(listener, artist, "Untrue");
    const newer = await createAlbum(listener, artist, "Burial");
    await createAlbum(listener, artist, "Nothing playable");
    await playableTrack(newer, "Distant Lights");
    await playableTrack(older, "Archangel");

    const body = await subsonicJson("getArtist", { id: String(artist) });

    expect(body.artist).toMatchObject({ id: String(artist), name: "Burial", albumCount: 2 });
    expect(albumNames(body)).toEqual(["Burial", "Untrue"]);
  });

  it("lists every album in id order when the client asks to include empty ones", async () => {
    const older = await createAlbum(listener, artist, "Untrue");
    const newer = await createAlbum(listener, artist, "Burial");
    const empty = await createAlbum(listener, artist, "Nothing playable");
    await playableTrack(newer, "Distant Lights");
    await playableTrack(older, "Archangel");

    const body = await subsonicJson("getArtist", { id: String(artist), includeEmpty: "true" });

    expect(albumNames(body)).toEqual(["Untrue", "Burial", "Nothing playable"]);
    expect(body.artist).toMatchObject({ albumCount: 3 });
    expect((body.artist as { album: object[] }).album[2]).toMatchObject({
      id: String(empty),
      songCount: 0,
      duration: 0,
    });
  });

  it.each([["%sabc"], [" %s"], ["%s.0"]])(
    "reads the id %j as Ruby's to_i does, as Active Record casts it",
    async (form) => {
      const body = await subsonicJson("getArtist", { id: form.replace("%s", String(artist)) });

      expect(body.artist).toMatchObject({ id: String(artist) });
    },
  );

  it.each([
    ["no id", {}],
    ["an id with no artist", { id: "999999" }],
    ["a word", { id: "abc" }],
  ])("answers error 70 for %s", async (_, params: Record<string, string>) => {
    const body = await subsonicJson("getArtist", params);

    expect(body).toMatchObject({ status: "failed", error: { code: 70, message: "Artist not found" } });
  });
});
