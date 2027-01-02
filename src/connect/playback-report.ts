// The player's own words for it (web/src/player/repeat.ts).
const REPEATS = ["off", "all", "one"] as const;
export type Repeat = (typeof REPEATS)[number];

// The songs, by id alone: a song's words can change, and each device asks for its own link to the sound.
export interface PlaybackQueue {
  // Made up by the device that made the queue, and new whenever its songs or their order change, so that
  // the others can tell whether they know it.
  queue_id: string;
  track_ids: number[];
  // The same songs in their list's own order, while the queue is shuffled.
  unshuffled_ids: number[] | null;
  index: number;
}

// What a device says it plays.
export interface PlaybackReport extends PlaybackQueue {
  position: number;
  playing: boolean;
  repeat: Repeat;
  // Whether the current song is already in the play history, so that going on elsewhere won't count it twice.
  counted: boolean;
  // From 0 to 1, or null on a device whose volume only its own buttons change.
  volume: number | null;
}

// The ids go into one statement, which D1 caps at 100 KB.
const MOST_SONGS = 10_000;
const LONGEST_ID = 64;

const isBoolean = (value: unknown) => typeof value === "boolean";
const isIds = (value: unknown): value is number[] =>
  Array.isArray(value) && value.length <= MOST_SONGS && value.every((id) => Number.isSafeInteger(id) && id > 0);

export const isPosition = (value: unknown) => typeof value === "number" && value >= 0;
export const isFraction = (value: unknown) => typeof value === "number" && value >= 0 && value <= 1;
export const isRepeat = (value: unknown) => REPEATS.some((repeat) => repeat === value);

type Sent<Shape> = Partial<Record<keyof Shape, unknown>>;
type Checks<Shape> = { [Field in keyof Shape]: (value: unknown, sent: Sent<Shape>) => boolean };

const QUEUE: Checks<PlaybackQueue> = {
  queue_id: (value) => typeof value === "string" && value !== "" && value.length <= LONGEST_ID,
  track_ids: (value) => isIds(value) && value.length > 0,
  unshuffled_ids: (value) => value === null || isIds(value),
  index: (value, { track_ids }) => Number.isInteger(value) && (track_ids as number[])[value as number] !== undefined,
};

const REPORT: Checks<PlaybackReport> = {
  ...QUEUE,
  position: isPosition,
  playing: isBoolean,
  repeat: isRepeat,
  counted: isBoolean,
  volume: (value) => value === null || isFraction(value),
};

const fieldsOf = <Shape>(checks: Checks<Shape>) => Object.keys(checks) as (keyof Shape)[];

// The first field that is missing or wrong, or null when all are right.
const firstWrong =
  <Shape>(checks: Checks<Shape>) =>
  (sent: Sent<Shape>) =>
    fieldsOf(checks).find((field) => !checks[field](sent[field], sent)) ?? null;

// Its own fields, and nothing else that came with them.
const only =
  <Shape>(checks: Checks<Shape>) =>
  (sent: Sent<Shape>) =>
    Object.fromEntries(fieldsOf(checks).map((field) => [field, sent[field]])) as Shape;

export const wrongField = firstWrong(REPORT);
export const asReport = only(REPORT);
export const wrongQueueField = firstWrong(QUEUE);
export const asQueue = only(QUEUE);
