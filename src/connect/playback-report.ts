// The player's own words for it (web/src/player/repeat.ts).
const REPEATS = ["off", "all", "one"] as const;
export type Repeat = (typeof REPEATS)[number];

// What a device says it plays: the songs by id alone, since a song's words can change, and each device
// asks for its own link to the sound.
export interface PlaybackReport {
  track_ids: number[];
  // The same songs in their list's own order, while the queue is shuffled.
  unshuffled_ids: number[] | null;
  index: number;
  position: number;
  playing: boolean;
  repeat: Repeat;
  // Whether the current song is already in the play history, so that going on elsewhere won't count it twice.
  counted: boolean;
}

// The ids go into one statement, which D1 caps at 100 KB.
const MOST_SONGS = 10_000;

const isBoolean = (value: unknown) => typeof value === "boolean";
const isIds = (value: unknown): value is number[] =>
  Array.isArray(value) && value.length <= MOST_SONGS && value.every((id) => Number.isSafeInteger(id) && id > 0);

type Sent = Partial<Record<keyof PlaybackReport, unknown>>;

const RIGHT: { [Field in keyof PlaybackReport]: (value: unknown, sent: Sent) => boolean } = {
  track_ids: (value) => isIds(value) && value.length > 0,
  unshuffled_ids: (value) => value === null || isIds(value),
  index: (value, { track_ids }) => Number.isInteger(value) && (track_ids as number[])[value as number] !== undefined,
  position: (value) => typeof value === "number" && value >= 0,
  playing: isBoolean,
  repeat: (value) => REPEATS.some((repeat) => repeat === value),
  counted: isBoolean,
};

const FIELDS = Object.keys(RIGHT) as (keyof PlaybackReport)[];

// The first field that is missing or wrong, or null for a report that can be kept.
export const wrongField = (sent: Sent) => FIELDS.find((field) => !RIGHT[field](sent[field], sent)) ?? null;

// The report's own fields, and nothing else that came with them.
export const asReport = (sent: Sent) =>
  Object.fromEntries(FIELDS.map((field) => [field, sent[field]])) as unknown as PlaybackReport;
