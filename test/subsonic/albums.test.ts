import { beforeEach, describe, expect, it } from "vitest";
import { attachAudio, createAlbum, createArtist, createTrack, createUser, resetLibrary } from "../support/library";
import { createListener, subsonicJson } from "../support/subsonic";

let listener: number;
let artist: number;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
  artist = await createArtist(listener, "Burial");
});

async function playableTrack(album: number, title: string, extra: Record<string, unknown> = {}) {
  const track = await createTrack(listener, album, artist, title, extra);
  await attachAudio(track);
  return track;
}

const songTitles = (body: Record<string, unknown>) =>
  ((body.album as { song: { title: string }[] }).song ?? []).map((song) => song.title);

describe("Subsonic getAlbum", () => {
  it("answers the album's entry, counting only its playable songs, with a cover art id of id and updated time", async () => {
    const album = await createAlbum(listener, artist, "Untrue", {
      year: 2007,
      genre: "Dubstep",
      updated_at: "2026-12-01 10:00:00.750000",
    });
    await playableTrack(album, "Archangel", { duration: 238.9 });
    await playableTrack(album, "Near Dark", { duration: 235.5 });
    await createTrack(listener, album, artist, "No audio yet", { duration: 100 });

    const body = await subsonicJson("getAlbum", { id: String(album) });

    expect(body.album).toMatchObject({
      id: String(album),
      name: "Untrue",
      artist: "Burial",
      artistId: String(artist),
      songCount: 2,
      duration: 474,
      year: 2007,
      genre: "Dubstep",
      coverArt: `${album}-${Date.UTC(2026, 11, 1, 10) / 1000}`,
    });
  });

  it("lists the playable songs by disc, then track number, then id, with a missing disc first", async () => {
    const album = await createAlbum(listener, artist, "Untrue");
    await playableTrack(album, "2-1", { disc_number: 2, track_number: 1 });
    await playableTrack(album, "1-2", { disc_number: 1, track_number: 2 });
    await playableTrack(album, "1-1", { disc_number: 1, track_number: 1 });
    await playableTrack(album, "1-1 again", { disc_number: 1, track_number: 1 });
    await playableTrack(album, "no disc", { disc_number: null, track_number: 9 });
    await createTrack(listener, album, artist, "no audio", { disc_number: 1, track_number: 1 });

    const body = await subsonicJson("getAlbum", { id: String(album) });

    expect(songTitles(body)).toEqual(["no disc", "1-1", "1-1 again", "1-2", "2-1"]);
  });

  it("sums durations as Ruby's Enumerable#sum does, with compensation, before truncating", async () => {
    const album = await createAlbum(listener, artist, "Ten tenths");
    for (let i = 1; i <= 10; i++) await playableTrack(album, `tenth ${i}`, { duration: 0.1 });

    const body = await subsonicJson("getAlbum", { id: String(album) });

    expect((body.album as { duration: number }).duration).toBe(1);
  });

  // Rails raises here (nil can't be coerced into Float) and answers 500 for albums 16 and 417.
  it("counts a playable track with no duration as nothing, where Rails fails", async () => {
    const album = await createAlbum(listener, artist, "Half known");
    await playableTrack(album, "known", { duration: 200.5 });
    await playableTrack(album, "unknown", { duration: null });

    const body = await subsonicJson("getAlbum", { id: String(album) });

    expect(body.album).toMatchObject({ songCount: 2, duration: 200 });
  });

  it.each([
    [
      "another user's album",
      async () => {
        const other = await createUser("other@example.com", "other-password");
        return createAlbum(other, await createArtist(other, "Burial"), "Untrue");
      },
    ],
    ["an id with no album", async () => 999_999],
  ])("answers error 70 for %s", async (_, makeAlbum) => {
    const body = await subsonicJson("getAlbum", { id: String(await makeAlbum()) });

    expect(body).toMatchObject({ status: "failed", error: { code: 70, message: "Album not found" } });
  });
});
