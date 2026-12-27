import { describe, expect, it } from "vitest";
import { volumeFor } from "../../web/src/player/gain";
import { playedEnough } from "../../web/src/player/plays";
import {
  advance,
  back,
  jumpTo,
  loadQueue,
  playFrom,
  QUEUE_KEY,
  saveQueue,
  shuffle,
  toggleShuffle,
} from "../../web/src/player/queue";
import { loadRepeat, nextRepeat, saveRepeat } from "../../web/src/player/repeat";

const track = (id: number, hasAudio = true) => ({
  id,
  title: `Track ${id}`,
  artist: "Burial",
  artist_id: 7,
  album: "Untrue",
  album_id: 9,
  cover_id: 4,
  duration: 200,
  has_audio: hasAudio,
  gain_db: null,
});

const ids = (queue: { tracks: { id: number }[] } | null) => queue?.tracks.map(({ id }) => id);

class MemoryStorage {
  values = new Map<string, string>();
  getItem = (key: string) => this.values.get(key) ?? null;
  setItem = (key: string, value: string) => void this.values.set(key, value);
}

describe("playFrom", () => {
  it("queues the playable tracks and starts at the one tapped", () => {
    const queue = playFrom([track(1), track(2, false), track(3), track(4)], 2);

    expect(ids(queue)).toEqual([1, 3, 4]);
    expect(queue!.index).toBe(1);
  });

  it("starts at the very row tapped when the list repeats a track", () => {
    expect(playFrom([track(1), track(2, false), track(3), track(1)], 3)!.index).toBe(2);
  });

  it("plays nothing for a track with no audio", () => {
    expect(playFrom([track(1), track(2, false)], 1)).toBeNull();
  });
});

describe("shuffle", () => {
  it("queues every playable track once, in a random order, from its first", () => {
    const rolls = [0.9, 0.1, 0.5];
    const queue = shuffle([track(1), track(2), track(3, false), track(4)], () => rolls.shift()!);

    expect(ids(queue)!.toSorted()).toEqual([1, 2, 4]);
    expect(ids(queue)).not.toEqual([1, 2, 4]);
    expect(queue!.index).toBe(0);
  });
});

describe("advance", () => {
  it("moves to the next track, and ends after the last", () => {
    const queue = playFrom([track(1), track(2)], 0)!;

    expect(advance(queue)!.index).toBe(1);
    expect(advance(advance(queue)!)).toBeNull();
  });
});

describe("advance, repeating the queue", () => {
  it("goes back to the first track after the last", () => {
    const queue = playFrom([track(1), track(2)], 1)!;

    expect(advance(queue, "all")!.index).toBe(0);
  });
});

describe("jumpTo", () => {
  it("moves to the track tapped in Up next", () => {
    expect(jumpTo(playFrom([track(1), track(2), track(3)], 0)!, 2)!.index).toBe(2);
  });

  it("goes nowhere past the queue's ends", () => {
    const queue = playFrom([track(1)], 0)!;

    expect(jumpTo(queue, 1)).toBeNull();
    expect(jumpTo(queue, -1)).toBeNull();
  });
});

describe("toggleShuffle", () => {
  const queue = playFrom([track(1), track(2), track(3), track(4)], 1)!;

  it("keeps the track playing and shuffles every other after it", () => {
    const shuffled = toggleShuffle(queue, () => 0);

    expect(shuffled.index).toBe(0);
    expect(ids(shuffled)![0]).toBe(2);
    expect(ids(shuffled)!.slice(1)).not.toEqual([1, 3, 4]);
    expect(ids(shuffled)!.toSorted()).toEqual([1, 2, 3, 4]);
  });

  it("turned off, goes back to the list's own order at the track playing", () => {
    const shuffled = toggleShuffle(queue, () => 0);
    const later = { ...shuffled, index: 2 };

    const restored = toggleShuffle(later);

    expect(ids(restored)).toEqual([1, 2, 3, 4]);
    expect(restored.tracks[restored.index]).toEqual(shuffled.tracks[2]);
    expect(restored.unshuffled).toBeUndefined();
  });

  it("can put a list started with Shuffle in order", () => {
    const started = shuffle([track(1), track(2), track(3)], () => 0)!;

    expect(ids(toggleShuffle(started))).toEqual([1, 2, 3]);
  });
});

describe("repeat", () => {
  it("goes from off, to the whole queue, to one song, and off again", () => {
    expect(nextRepeat("off")).toBe("all");
    expect(nextRepeat("all")).toBe("one");
    expect(nextRepeat("one")).toBe("off");
  });

  it("is kept between visits, and off when nothing sensible was saved", () => {
    const storage = new MemoryStorage();
    expect(loadRepeat(storage)).toBe("off");

    saveRepeat(storage, "all");
    expect(loadRepeat(storage)).toBe("all");

    storage.setItem("synthwaves.repeat", "sideways");
    expect(loadRepeat(storage)).toBe("off");
  });
});

describe("back", () => {
  const queue = { ...playFrom([track(1), track(2)], 1)! };

  it("restarts the track once it has played 3 seconds", () => {
    expect(back(queue, 3.5)).toEqual({ queue, restart: true });
  });

  it("goes to the track before in its first 3 seconds", () => {
    expect(back(queue, 2)).toEqual({ queue: { ...queue, index: 0 }, restart: false });
  });

  it("restarts the first track, which has none before it", () => {
    const first = { ...queue, index: 0 };

    expect(back(first, 1)).toEqual({ queue: first, restart: true });
  });
});

describe("saveQueue and loadQueue", () => {
  it("keep the queue and where it is between visits", () => {
    const storage = new MemoryStorage();
    const queue = playFrom([track(1), track(2)], 1)!;

    saveQueue(storage, queue);

    expect(loadQueue(storage)).toEqual(queue);
  });

  it("play on when the browser has no room for the queue", () => {
    const full = {
      getItem: () => null,
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };

    expect(() => saveQueue(full, playFrom([track(1)], 0)!)).not.toThrow();
  });

  it("start empty when nothing was saved, or what was saved isn't a queue", () => {
    const storage = new MemoryStorage();
    expect(loadQueue(storage)).toBeNull();

    for (const saved of ["not json", "[]", '{"tracks":[],"index":0}', '{"tracks":[{"id":1}],"index":4}']) {
      storage.setItem(QUEUE_KEY, saved);
      expect(loadQueue(storage)).toBeNull();
    }
  });
});

describe("volumeFor", () => {
  it("lowers a loud track by its gain", () => {
    expect(volumeFor(-6, 1)).toBeCloseTo(0.501, 3);
    expect(volumeFor(-6, 0.5)).toBeCloseTo(0.251, 3);
  });

  it("never raises a quiet track, as Rails plays it without the EQ", () => {
    expect(volumeFor(4.5, 0.8)).toBe(0.8);
  });

  it("leaves a track with no gain measured at the slider's volume", () => {
    expect(volumeFor(null, 0.7)).toBe(0.7);
  });
});

describe("playedEnough", () => {
  it("counts a play at half a short track", () => {
    expect(playedEnough(99, 200)).toBe(false);
    expect(playedEnough(100, 200)).toBe(true);
  });

  it("counts a play at four minutes of a long one", () => {
    expect(playedEnough(239, 600)).toBe(false);
    expect(playedEnough(240, 600)).toBe(true);
  });

  it("never counts a track whose length isn't known yet", () => {
    expect(playedEnough(30, Number.NaN)).toBe(false);
  });
});
