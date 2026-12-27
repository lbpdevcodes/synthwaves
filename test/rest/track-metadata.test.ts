import { beforeEach, describe, expect, it } from "vitest";
import {
  createAlbum,
  createArtist,
  createTrack,
  createUser,
  createVideo,
  resetLibrary,
  tag,
  tagGenre,
} from "../support/library";
import { getJson } from "../support/rest";
import { createListener } from "../support/subsonic";

let listener: number;
let song: (title: string, extra?: Record<string, unknown>) => Promise<number>;
let episode: (title: string, extra?: Record<string, unknown>) => Promise<number>;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
  const burial = await createArtist(listener, "Burial");
  const untrue = await createAlbum(listener, burial, "Untrue");
  const show = await createArtist(listener, "A Podcast", "podcast");
  const season = await createAlbum(listener, show, "Season 1");
  song = (title, extra = {}) => createTrack(listener, untrue, burial, title, extra);
  episode = (title, extra = {}) => createTrack(listener, season, show, title, extra);
});

describe("GET /api/v1/track_metadata", () => {
  it("lists every genre any track is tagged with, by name, whoever tagged it", async () => {
    await tag(listener, { type: "Track", id: await song("Archangel") }, "garage");
    await tag(listener, { type: "Track", id: await song("Near Dark") }, "night", "mood");
    await tagGenre(listener, await createVideo(listener, "Heat"), "crime");
    const stranger = await createUser("stranger@example.com", "secret");
    const theirArtist = await createArtist(stranger, "Someone");
    const theirTrack = await createTrack(
      stranger,
      await createAlbum(stranger, theirArtist, "Theirs"),
      theirArtist,
      "Theirs",
    );
    await tag(stranger, { type: "Track", id: theirTrack }, "ambient");

    const { status, body } = await getJson("/api/v1/track_metadata");

    expect(status).toBe(200);
    expect(body.genres).toEqual(["ambient", "garage"]);
  });

  it("lists the languages of the user's music, sorted, without blanks", async () => {
    await song("Archangel", { language: "fr" });
    await song("Near Dark", { language: "en" });
    await song("Ghost Hardware", { language: "en" });
    await song("Untitled", { language: "" });
    await song("Etched Headplate");
    await episode("Pilot", { language: "de" });

    expect((await getJson("/api/v1/track_metadata")).body.languages).toEqual(["en", "fr"]);
  });

  it("lists the decades of the user's music, newest first", async () => {
    await song("Archangel", { release_year: 2007 });
    await song("Near Dark", { release_year: 2001 });
    await song("Old", { release_year: 1999 });
    await song("Undated");
    await episode("Pilot", { release_year: 2021 });

    const { body } = await getJson("/api/v1/track_metadata");

    expect(Object.keys(body)).toEqual(["genres", "languages", "decades"]);
    expect(body.decades).toEqual([2000, 1990]);
  });
});
