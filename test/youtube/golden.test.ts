import { describe, expect, it } from "vitest";
import golden from "../fixtures/youtube-golden.json";
import { attribute, enrich, playlistArtist, playlistIdIn, releaseNote } from "../../src/youtube/parsers";

// Every answer here is what Rails' parsers gave for the same input (scripts/youtube-golden.rb), in 2026.
const YEAR = 2026;
type Text = string | null;

describe("the YouTube parsers, against Rails' answers", () => {
  it("YoutubeMetadataEnricher", () => {
    for (const { input, output } of golden.enricher) {
      const [title, channelName, playlistTitle] = input as [Text, Text, Text];
      expect({ input, output: enrich({ title, channelName, playlistTitle }) }).toEqual({ input, output });
    }
  });

  it("YoutubePlaylistArtist", () => {
    for (const { input, output } of golden.playlist_artist)
      expect({ input, output: playlistArtist(input) }).toEqual({ input, output });
  });

  it("YoutubeReleaseNote", () => {
    for (const { input, output } of golden.release_note)
      expect({ input, output: releaseNote(input, YEAR) }).toEqual({ input, output });
  });

  it("YoutubeUrlParser.extract_playlist_id", () => {
    for (const { input, output } of golden.url)
      expect({ input, output: playlistIdIn(input) }).toEqual({ input, output });
  });

  it("YoutubeTrackAttribution", () => {
    for (const { input, output } of golden.attribution) {
      const [title, description, channelName, playlistTitle] = input as [Text, Text, Text, Text];
      expect({ input, output: attribute({ title, description, channelName, playlistTitle }, YEAR) }).toEqual({
        input,
        output,
      });
    }
  });
});
