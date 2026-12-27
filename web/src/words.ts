import type { ListedTrack } from "./player/queue";

const NUMBER = new Intl.NumberFormat("en-US");

// "1 song", "1,392 songs".
export const counted = (count: number, one: string, many = `${one}s`): string =>
  `${NUMBER.format(count)} ${count === 1 ? one : many}`;

// "48 min", or "7 hr 5 min".
export function length(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  return minutes >= 60 ? `${Math.floor(minutes / 60)} hr ${minutes % 60} min` : `${minutes} min`;
}

export const songsAndLength = (songs: ListedTrack[]): string =>
  `${counted(songs.length, "song")}, ${length(songs.reduce((total, song) => total + (song.duration ?? 0), 0))}`;
