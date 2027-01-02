import { idLiterals } from "../db/id-list";
import { songs, type Song } from "../web/songs";
import type { PlaybackReport, Repeat } from "./playback-report";
import type { SavedPlayback } from "./turn";

// What a listener plays, as a device needs it to go on.
export interface Playback {
  queue_id: string;
  songs: Song[];
  unshuffled_ids: number[] | null;
  index: number;
  position: number;
  playing: boolean;
  repeat: Repeat;
  counted: boolean;
}

const sessionOf = (env: Env, userId: number) => env.PLAYBACK.getByName(String(userId));

export const connectDevice = (env: Env, userId: number, request: Request): Promise<Response> =>
  sessionOf(env, userId).fetch(request);

// Ends the devices' connections. One that is still signed in connects again.
export const disconnectDevices = (env: Env, userId: number): Promise<void> => sessionOf(env, userId).letGo();

// Answers whether it still counted: another device may have taken the turn.
export const savePlayback = (env: Env, userId: number, turn: number, report: PlaybackReport): Promise<boolean> =>
  sessionOf(env, userId).save(turn, report);

export async function findPlayback(env: Env, userId: number) {
  const { turn, device, playback } = await sessionOf(env, userId).current();
  return {
    turn,
    device_id: device?.id ?? null,
    playback: playback && toGoOnWith(playback, await songsById(env.DB, userId, playback.track_ids)),
  };
}

async function songsById(db: D1Database, userId: number, ids: number[]): Promise<Map<number, Song>> {
  const found = await songs(db, `WHERE "tracks"."user_id" = ? AND "tracks"."id" IN (${idLiterals(ids)})`, userId);
  return new Map(found.map((song) => [song.id, song]));
}

// The saved playback with the songs there still are. The place in them follows the song it was on. When
// that one is gone it is the next one's start, or the first's after the last. A song
// is at its end at most, however long ago a device last said it played.
function toGoOnWith(saved: SavedPlayback, songOf: Map<number, Song>): Playback | null {
  const left = (ids: number[]) => ids.flatMap((id) => songOf.get(id) ?? []);
  const songs = left(saved.track_ids);
  if (!songs.length) return null;
  const index = left(saved.track_ids.slice(0, saved.index)).length;
  const current = songOf.get(saved.track_ids[saved.index]!);
  return {
    queue_id: saved.queue_id,
    songs,
    unshuffled_ids: saved.unshuffled_ids?.filter((id) => songOf.has(id)) ?? null,
    index: songs[index] ? index : 0,
    position: current ? Math.min(saved.position, current.duration ?? Infinity) : 0,
    playing: saved.playing,
    repeat: saved.repeat,
    counted: current !== undefined && saved.counted,
  };
}
