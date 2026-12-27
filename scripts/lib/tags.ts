// MetadataExtractor's fields, from what music-metadata reads in a file (as WahWah reads it in Rails).
// Kept apart from the reader, so it runs anywhere.
import type { ICommonTagsResult, IFormat } from "music-metadata";

// What music-metadata's parseFile answers, the parts read here. Its own type, so a release that renames
// a field fails the type check rather than reading nothing.
export type ReadTags = { common: Partial<ICommonTagsResult>; format: Partial<IFormat> };

export interface Tags {
  title: string | null;
  artist: string | null;
  album: string | null;
  year: number | null;
  genre: string | null;
  track_number: number | null;
  disc_number: number | null;
  duration: number | null;
  bitrate: number | null;
  cover_art: { data: Uint8Array; mime_type: string } | null;
}

export function tagsOf({ common, format }: ReadTags): Tags {
  const picture = common.picture?.[0];
  return {
    title: presence(common.title),
    artist: presence(common.artist),
    album: presence(common.album),
    year: common.year ?? yearIn(common.date),
    genre: presence(common.genres?.[0]),
    track_number: common.trackNumber ?? null,
    disc_number: common.discNumber ?? null,
    duration: format.duration ?? null,
    // WahWah reads kilobits a second; music-metadata, bits.
    bitrate: bitrateOf(format),
    cover_art: picture ? { data: picture.data, mime_type: picture.format } : null,
  };
}

const presence = (value: string | undefined) => (value === undefined || value.trim() === "" ? null : value);

// MetadataExtractor#parse_year: the first four digits.
function yearIn(date: string | undefined): number | null {
  const found = date?.match(/\d{4}/);
  return found ? Number(found[0]) : null;
}

// WahWah reads a FLAC file's bitrate from its stream info, as sample rate times bit depth (the channels
// left out), so a 16-bit, 44.1 kHz file is 705 whichever its size. Other formats take what was measured.
function bitrateOf(format: ReadTags["format"]): number | null {
  if (format.container === "FLAC" && format.sampleRate && format.bitsPerSample)
    return Math.floor((format.sampleRate * format.bitsPerSample) / 1000);
  return format.bitrate === undefined ? null : Math.round(format.bitrate / 1000);
}
