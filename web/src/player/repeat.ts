import type { KeyValueStore } from "./queue";

// Whether the queue ends, starts over, or stays on one song.
const REPEATS = ["off", "all", "one"] as const;
export type Repeat = (typeof REPEATS)[number];

const KEY = "synthwaves.repeat";

export const nextRepeat = (repeat: Repeat): Repeat => REPEATS[(REPEATS.indexOf(repeat) + 1) % REPEATS.length]!;

export const loadRepeat = (storage: KeyValueStore): Repeat =>
  REPEATS.find((repeat) => repeat === storage.getItem(KEY)) ?? "off";

export const saveRepeat = (storage: KeyValueStore, repeat: Repeat): void => storage.setItem(KEY, repeat);
