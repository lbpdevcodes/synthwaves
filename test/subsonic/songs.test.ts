import { beforeEach, describe, expect, it } from "vitest";
import {
  attachAudio,
  createAlbum,
  createArtist,
  createTrack,
  createUser,
  favorite,
  resetLibrary,
} from "../support/library";
import { createListener, subsonicJson } from "../support/subsonic";

let listener: number;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
});

const NOT_FOUND = { code: 70, message: "Song not found" };

describe("Subsonic getSong", () => {
  it.each([
    [
      "a track with no audio",
      async () => {
        const artist = await createArtist(listener, "Burial");
        return createTrack(listener, await createAlbum(listener, artist, "Untrue"), artist, "Etched Headplate");
      },
    ],
    [
      "another user's track",
      async () => {
        const other = await createUser("other@example.com", "other-password");
        const artist = await createArtist(other, "Burial");
        const track = await createTrack(other, await createAlbum(other, artist, "Untrue"), artist, "Ghost Hardware");
        await attachAudio(track);
        return track;
      },
    ],
    ["an id with no track", async () => 999_999],
  ])("answers error 70 for %s", async (_, makeTrack) => {
    const track = await makeTrack();

    const body = await subsonicJson("getSong", { id: String(track) });

    expect(body).toMatchObject({ status: "failed", error: NOT_FOUND });
  });

  it("answers a playable track's entry, with the album's year and genre and the track's own artist", async () => {
    const albumArtist = await createArtist(listener, "Various Artists");
    const trackArtist = await createArtist(listener, "Burial");
    const album = await createAlbum(listener, albumArtist, "Warp 30", { year: 2019, genre: "Electronic" });
    const track = await createTrack(listener, album, trackArtist, "Archangel", {
      track_number: 4,
      duration: 238.9,
      file_format: "flac",
      file_size: 31_000_000,
      bitrate: 1024,
    });
    await attachAudio(track);

    const body = await subsonicJson("getSong", { id: String(track) });

    expect(body.song).toEqual({
      id: String(track),
      parent: String(album),
      isDir: false,
      title: "Archangel",
      album: "Warp 30",
      artist: "Burial",
      track: 4,
      year: 2019,
      genre: "Electronic",
      size: 31_000_000,
      contentType: "audio/flac",
      suffix: "flac",
      duration: 238,
      bitRate: 1024,
      albumId: String(album),
      artistId: String(trackArtist),
      type: "music",
    });
  });

  it("leaves out what is nil, keeps an empty format, and calls an unknown format audio/mpeg", async () => {
    const artist = await createArtist(listener, "Unknown");
    const album = await createAlbum(listener, artist, "Untitled");
    const track = await createTrack(listener, album, artist, "Untitled 1", { file_format: "" });
    await attachAudio(track);

    const body = await subsonicJson("getSong", { id: String(track) });

    expect(body.song).toEqual({
      id: String(track),
      parent: String(album),
      isDir: false,
      title: "Untitled 1",
      album: "Untitled",
      artist: "Unknown",
      contentType: "audio/mpeg",
      suffix: "",
      albumId: String(album),
      artistId: String(artist),
      type: "music",
    });
  });

  it("says when the user starred the track, in ISO 8601 with whole seconds", async () => {
    const artist = await createArtist(listener, "Burial");
    const track = await createTrack(listener, await createAlbum(listener, artist, "Untrue"), artist, "Archangel");
    await attachAudio(track);
    await favorite(listener, "Track", track, "2026-11-11 10:00:59.987654");

    const body = await subsonicJson("getSong", { id: String(track) });

    expect((body.song as { starred?: string }).starred).toBe("2026-11-11T10:00:59Z");
  });
});
