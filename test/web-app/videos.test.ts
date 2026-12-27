import { describe, expect, it } from "vitest";
import { episodeLabel, episodeToPlay, seasonsOf, seasonToOpen, worthSaving } from "../../web/src/videos";

const episode = (season: number | null, watched_at: string | null = null) => ({ season, watched_at });

describe("seasonsOf", () => {
  it("lists each season once, in order, with episodes of none at the end", () => {
    expect(seasonsOf([episode(1), episode(1), episode(2), episode(null)])).toEqual([1, 2, null]);
  });
});

describe("seasonToOpen", () => {
  it("is the season watched last", () => {
    expect(seasonToOpen([episode(1, "2026-01-01"), episode(4, "2026-03-01"), episode(5, "2026-02-01")])).toBe(4);
  });

  it("is the first when nothing was watched", () => {
    expect(seasonToOpen([episode(1), episode(2)])).toBe(1);
  });
});

describe("episodeLabel", () => {
  it("names the season and episode, as far as they are known", () => {
    expect(episodeLabel({ season: 2, episode: 5 })).toBe("Season 2, episode 5");
    expect(episodeLabel({ season: null, episode: 5 })).toBe("Episode 5");
    expect(episodeLabel({ season: null, episode: null })).toBe("");
  });
});

describe("worthSaving", () => {
  it("saves every ten seconds of playing, and after any jump", () => {
    expect(worthSaving(100, 105)).toBe(false);
    expect(worthSaving(100, 110)).toBe(true);
    expect(worthSaving(100, 40)).toBe(true);
  });
});

describe("episodeToPlay", () => {
  const seen = (id: number, finished: boolean, watched_at: string | null) => ({ id, finished, watched_at });

  it("is the episode left part way", () => {
    expect(episodeToPlay([seen(1, true, "2026-01-01"), seen(2, false, "2026-01-02"), seen(3, false, null)])!.id).toBe(
      2,
    );
  });

  it("is the one after the last finished", () => {
    expect(episodeToPlay([seen(1, true, "2026-01-01"), seen(2, false, null)])!.id).toBe(2);
  });

  it("is the first when none was watched, or the last was finished", () => {
    expect(episodeToPlay([seen(1, false, null), seen(2, false, null)])!.id).toBe(1);
    expect(episodeToPlay([seen(1, false, null), seen(2, true, "2026-01-01")])!.id).toBe(1);
  });
});
