import { idLiterals } from "../db/id-list";
import { songs, type Song } from "../web/songs";
import type { PlaybackReport, Repeat } from "./playback-report";
import type { SavedPlayback } from "./playback-session";

// What a listener plays, as a device needs it to go on.
export interface Playback {
  songs: Song[];
  unshuffled_ids: number[] | null;
  index: number;
  position: number;
  playing: boolean;
  repeat: Repeat;
  counted: boolean;
}

const sessionOf = (env: Env, userId: number) => env.PLAYBACK.getByName(String(userId));

export async function savePlayback(env: Env, userId: number, report: PlaybackReport): Promise<void> {
  await sessionOf(env, userId).save(report);
}

export async function findPlayback(env: Env, userId: number): Promise<Playback | null> {
  const saved = await sessionOf(env, userId).saved();
  return saved && toGoOnWith(saved, await songsById(env.DB, userId, saved.track_ids));
}

async function songsById(db: D1Database, userId: number, ids: number[]): Promise<Map<number, Song>> {
  const found = await songs(db, `WHERE "tracks"."user_id" = ? AND "tracks"."id" IN (${idLiterals(ids)})`, userId);
  return new Map(found.map((song) => [song.id, song]));
}

// The saved playback with the songs there still are. The place in them follows the song it was on. When
// that one is gone it is the next one's start, or the first's after the last.
function toGoOnWith(saved: SavedPlayback, songOf: Map<number, Song>): Playback | null {
  const left = (ids: number[]) => ids.flatMap((id) => songOf.get(id) ?? []);
  const songs = left(saved.track_ids);
  if (!songs.length) return null;
  const index = left(saved.track_ids.slice(0, saved.index)).length;
  const current = songOf.get(saved.track_ids[saved.index]!);
  return {
    songs,
    unshuffled_ids: saved.unshuffled_ids?.filter((id) => songOf.has(id)) ?? null,
    index: songs[index] ? index : 0,
    position: current ? positionNow(saved, current) : 0,
    playing: saved.playing,
    repeat: saved.repeat,
    counted: current !== undefined && saved.counted,
  };
}

// Nobody reports each second: a song that plays is as much further on as the time since it was saved, to
// its end at most.
function positionNow({ position, playing, saved_at }: SavedPlayback, { duration }: Song): number {
  if (!playing) return position;
  return Math.min(position + (Date.now() - saved_at) / 1000, duration ?? Infinity);
}
