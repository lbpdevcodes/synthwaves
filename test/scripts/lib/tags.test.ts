import { describe, expect, it } from "vitest";
import { tagsOf } from "../../../scripts/lib/tags";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);

describe("tagsOf, MetadataExtractor's fields from what the tag reader found", () => {
  it("takes the names, the year from a date, the first genre, the numbers and the first picture", () => {
    const tags = tagsOf({
      common: {
        title: "Archangel",
        artist: "Burial",
        album: "Untrue",
        date: "2007-11-05",
        genres: ["Dubstep", "Electronic"],
        trackNumber: 2,
        discNumber: 1,
        picture: [{ format: "image/jpeg", data: JPEG }],
      },
      format: { duration: 238.52, bitrate: 320000 },
    });

    expect(tags).toEqual({
      title: "Archangel",
      artist: "Burial",
      album: "Untrue",
      year: 2007,
      genre: "Dubstep",
      track_number: 2,
      disc_number: 1,
      duration: 238.52,
      bitrate: 320,
      cover_art: { data: JPEG, mime_type: "image/jpeg" },
    });
  });

  it("gives a FLAC file the bitrate WahWah gives it, from its sample rate and depth", () => {
    const tags = tagsOf({
      common: {},
      format: { container: "FLAC", sampleRate: 44100, bitsPerSample: 16, numberOfChannels: 2, bitrate: 912345 },
    });

    expect(tags.bitrate).toBe(705);
  });

  it("leaves out what is blank or missing, as presence does", () => {
    const tags = tagsOf({ common: { title: "  ", artist: "", genres: [] }, format: {} });

    expect(tags).toEqual({
      title: null,
      artist: null,
      album: null,
      year: null,
      genre: null,
      track_number: null,
      disc_number: null,
      duration: null,
      bitrate: null,
      cover_art: null,
    });
  });

  it("prefers the year field, and reads one inside other text", () => {
    expect(tagsOf({ common: { year: 1995, date: "2001" }, format: {} }).year).toBe(1995);
    expect(tagsOf({ common: { date: "Released 1979, remastered" }, format: {} }).year).toBe(1979);
  });
});
