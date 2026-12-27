import { useSyncExternalStore } from "react";

export interface PlaybackTime {
  current: number;
  duration: number;
}

// Where the song is. It changes several times a second, so it lives outside the player's context: only
// what shows the time draws again, never a page's long list.
class PlaybackTimeStore {
  #time: PlaybackTime = { current: 0, duration: 0 };
  #listeners = new Set<() => void>();

  read = (): PlaybackTime => this.#time;

  set(time: PlaybackTime): void {
    this.#time = time;
    for (const listener of this.#listeners) listener();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };
}

export const playbackTime = new PlaybackTimeStore();

export const usePlaybackTime = (): PlaybackTime => useSyncExternalStore(playbackTime.subscribe, playbackTime.read);
