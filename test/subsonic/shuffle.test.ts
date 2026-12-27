import { describe, expect, it } from "vitest";
import { arrange } from "../../src/subsonic/smart-playlist-shuffle";

// SmartPlaylistShuffle#arrange sorts by [Zlib.crc32("seed:id"), id]. Expected orders computed in Ruby.
describe("a saved shuffle", () => {
  const ids = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12283, 99999];

  it("orders ids as Ruby's SmartPlaylistShuffle does for the same seed", () => {
    expect(arrange(ids, 42)).toEqual([10, 9, 5, 1, 8, 4, 6, 2, 99999, 12283, 3, 7]);
    expect(arrange(ids, 1_234_567)).toEqual([3, 7, 99999, 12283, 6, 2, 4, 8, 10, 5, 1, 9]);
    expect(arrange(ids, 2 ** 31 - 1)).toEqual([8, 4, 9, 5, 1, 10, 3, 7, 6, 2, 99999, 12283]);
  });
});
