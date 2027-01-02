import type { Device } from "./device";
import type { PlaybackQueue, PlaybackReport } from "./playback-report";

// A report, with when it was true, in milliseconds.
export interface SavedPlayback extends PlaybackReport {
  saved_at: number;
}

// Whose turn it is to play, and what. Each time the music goes to a device the turn's number goes up, so
// a device that was away can tell its turn is over, and nothing it says about an old one counts.
export interface Turn {
  turn: number;
  device: Device | null;
  playback: SavedPlayback | null;
}

export const NOBODYS: Turn = { turn: 0, device: null, playback: null };

// Why a device can't have what it asked for.
export type Reason = "stale" | "gone" | "nothing" | "malformed";

export class Refused extends Error {
  readonly reason: Reason;

  constructor(reason: Reason) {
    super(reason);
    this.reason = reason;
  }
}

const sure = (holds: boolean, reason: Reason) => {
  if (!holds) throw new Refused(reason);
};

// How long a playing device may say nothing before it is taken to have stopped. A browser slows a hidden
// page's timers to one a minute, so a ping can be that late.
const PATIENCE = 90_000;

// The turn as it is now. Nobody reports each second: what plays is as much further on as the time since,
// or as far as its device can have come, if that was last heard from a while ago.
export function asOf(kept: Turn, now: number, lastHeard = now): Turn {
  if (!kept.playback) return kept;
  const { position, playing, saved_at } = kept.playback;
  const until = Math.min(now, Math.max(lastHeard, saved_at) + PATIENCE);
  const since = playing ? Math.max(until - saved_at, 0) / 1000 : 0;
  return { ...kept, playback: { ...kept.playback, position: position + since, saved_at: now } };
}

// The device is gone. Its turn stays its own, in case it comes back.
export const stopped = (current: Turn): Turn => ({
  ...current,
  playback: current.playback && { ...current.playback, playing: false },
});

// The device starts something: the turn is its own.
export const take = ({ turn }: Turn, device: Device, playback: PlaybackReport, now: number): Turn => ({
  turn: turn + 1,
  device,
  playback: { ...playback, saved_at: now },
});

// What the device whose turn it is does now.
export function report(current: Turn, turn: number, playback: PlaybackReport, now: number): Turn {
  sure(turn === current.turn, "stale");
  return { ...current, playback: { ...playback, saved_at: now } };
}

// The device to ask for something, as long as it is still the one the asker had in mind.
export function playerFor(current: Turn, turn: number): Device {
  if (!current.device) throw new Refused("nothing");
  sure(turn === current.turn, "stale");
  return current.device;
}

// The music goes on at another device, from where it is.
export function transfer(current: Turn, turn: number, to: Device | undefined): Turn {
  if (!current.playback) throw new Refused("nothing");
  sure(turn === current.turn, "stale");
  if (!to) throw new Refused("gone");
  return { ...current, turn: turn + 1, device: to };
}

// Other songs, or another order, for the device that plays. Without a restart the song goes on.
export interface QueueChange {
  turn: number;
  instead_of: string;
  restart: boolean;
  queue: PlaybackQueue;
}

const FROM_THE_START = { position: 0, playing: true, counted: false };

export function requeue(current: Turn, { turn, instead_of, restart, queue }: QueueChange): Turn {
  sure(turn === current.turn && current.playback?.queue_id === instead_of, "stale");
  return { ...current, playback: { ...current.playback!, ...queue, ...(restart ? FROM_THE_START : {}) } };
}
