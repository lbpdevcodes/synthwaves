import { describe, expect, it } from "vitest";
import { mostPlayedFirst, newestFirst, recentlyPlayedFirst } from "../../web/src/orders";

const playlist = (id: number | "favorites", last_played_at: string | null) => ({ id, last_played_at });

describe("recentlyPlayedFirst", () => {
  it("puts the last played first, and those never played after, in the order they came", () => {
    const sorted = recentlyPlayedFirst([
      playlist(1, null),
      playlist(2, "2026-12-01 08:00:00"),
      playlist(3, null),
      playlist(4, "2026-12-03 08:00:00"),
    ]);

    expect(sorted.map(({ id }) => id)).toEqual([4, 2, 1, 3]);
  });

  it("keeps Favorites first whenever it was played", () => {
    const sorted = recentlyPlayedFirst([playlist("favorites", null), playlist(1, "2026-12-01 08:00:00")]);

    expect(sorted.map(({ id }) => id)).toEqual(["favorites", 1]);
  });
});

describe("mostPlayedFirst", () => {
  it("sorts by plays, and keeps A to Z among equals", () => {
    const sorted = mostPlayedFirst([
      { name: "a", plays_count: 0 },
      { name: "b", plays_count: 3 },
      { name: "c", plays_count: 0 },
    ]);

    expect(sorted.map(({ name }) => name)).toEqual(["b", "a", "c"]);
  });
});

describe("newestFirst", () => {
  it("puts what was added last first", () => {
    const sorted = newestFirst([{ added_at: "2026-01-01 00:00:00" }, { added_at: "2026-02-01 00:00:00" }]);

    expect(sorted[0]!.added_at).toBe("2026-02-01 00:00:00");
  });
});
