import type { Repeat } from "./repeat";

// The play queue, as plain data: the player keeps one, and the browser keeps it between visits.
export interface QueueTrack {
  id: number;
  title: string;
  artist: string;
  artist_id: number;
  album: string;
  album_id: number;
  cover_id: number | null;
  duration: number | null;
  gain_db: number | null;
}

export interface Queue {
  tracks: QueueTrack[];
  index: number;
  // The list's own order, while the queue is shuffled.
  unshuffled?: QueueTrack[];
}

export interface ListedTrack extends QueueTrack {
  has_audio: boolean;
}

// Rails' old player kept "playerQueue" in another shape on the same origin, so this key is new.
export const QUEUE_KEY = "synthwaves.queue";

// A track restarts, rather than going back, once it has played this long.
const RESTART_AFTER = 3;

const playable = (tracks: ListedTrack[]): QueueTrack[] =>
  tracks
    .filter((track) => track.has_audio)
    .map(({ id, title, artist, artist_id, album, album_id, cover_id, duration, gain_db }) => ({
      id,
      title,
      artist,
      artist_id,
      album,
      album_id,
      cover_id,
      duration,
      gain_db,
    }));

// A copy in a random order (Fisher-Yates).
function mixed(tracks: QueueTrack[], random: () => number): QueueTrack[] {
  const mix = [...tracks];
  for (let i = mix.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [mix[i], mix[j]] = [mix[j]!, mix[i]!];
  }
  return mix;
}

// The playable tracks, starting at the one tapped. A track with no audio plays nothing.
export function playFrom(tracks: ListedTrack[], index: number): Queue | null {
  if (!tracks[index]?.has_audio) return null;
  return { tracks: playable(tracks), index: playable(tracks.slice(0, index)).length };
}

// The playable tracks in a random order, from the first.
export function shuffle(tracks: ListedTrack[], random: () => number = Math.random): Queue | null {
  const unshuffled = playable(tracks);
  return unshuffled.length ? { tracks: mixed(unshuffled, random), index: 0, unshuffled } : null;
}

// Shuffle turned on keeps the track playing and mixes the rest after it. Turned off, the list's own
// order comes back, at the track playing.
export function toggleShuffle(queue: Queue, random: () => number = Math.random): Queue {
  const current = queue.tracks[queue.index]!;
  if (queue.unshuffled) {
    const index = queue.unshuffled.findIndex((track) => track.id === current.id);
    return { tracks: queue.unshuffled, index: Math.max(index, 0) };
  }
  const others = queue.tracks.filter((_, index) => index !== queue.index);
  return { tracks: [current, ...mixed(others, random)], index: 0, unshuffled: queue.tracks };
}

// The track at a place in the queue, or null when there is none.
export const jumpTo = (queue: Queue, index: number): Queue | null => (queue.tracks[index] ? { ...queue, index } : null);

// The next track. After the last comes the first when the queue repeats, otherwise null.
export const advance = (queue: Queue, repeat: Repeat = "off"): Queue | null =>
  jumpTo(queue, queue.index + 1) ?? (repeat === "all" ? jumpTo(queue, 0) : null);

// Previous: the track before, in a track's first seconds; otherwise the same track from its start.
export function back(queue: Queue, currentTime: number): { queue: Queue; restart: boolean } {
  if (currentTime >= RESTART_AFTER || queue.index === 0) return { queue, restart: true };
  return { queue: { ...queue, index: queue.index - 1 }, restart: false };
}

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

// A queue the browser has no room for plays on, and isn't there next visit.
export function saveQueue(storage: KeyValueStore, queue: Queue): void {
  try {
    storage.setItem(QUEUE_KEY, JSON.stringify(queue));
  } catch {
    // Nothing to do: playing matters more than remembering.
  }
}

// The saved queue, or null when there is none or it isn't one (an old shape, or hand-edited).
export function loadQueue(storage: KeyValueStore): Queue | null {
  try {
    const saved = JSON.parse(storage.getItem(QUEUE_KEY) ?? "null") as Partial<Queue> | null;
    const tracks = saved?.tracks;
    const index = saved?.index;
    if (!Array.isArray(tracks) || typeof index !== "number" || !tracks[index]) return null;
    return { tracks, index, ...(Array.isArray(saved?.unshuffled) ? { unshuffled: saved.unshuffled } : {}) };
  } catch {
    return null;
  }
}
