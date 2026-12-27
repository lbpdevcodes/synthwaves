// What the video pages work out from a show's episodes, and when the player saves where it is.
interface Watched {
  watched_at: string | null;
}

// Each season once, as the episodes come. null stands for episodes with no season.
export const seasonsOf = (episodes: { season: number | null }[]): (number | null)[] => [
  ...new Set(episodes.map(({ season }) => season)),
];

const lastWatched = <T extends Watched>(episodes: T[]): T | null =>
  episodes.reduce<T | null>(
    (last, episode) => (episode.watched_at !== null && episode.watched_at > (last?.watched_at ?? "") ? episode : last),
    null,
  );

export const seasonToOpen = (episodes: (Watched & { season: number | null })[]): number | null =>
  (lastWatched(episodes) ?? episodes[0])?.season ?? null;

// The episode left part way, or the one after the last finished, or the first.
export function episodeToPlay<T extends Watched & { finished: boolean }>(episodes: T[]): T | null {
  const last = lastWatched(episodes);
  if (!last) return episodes[0] ?? null;
  return last.finished ? (episodes[episodes.indexOf(last) + 1] ?? episodes[0]!) : last;
}

export function episodeLabel({ season, episode }: { season: number | null; episode: number | null }): string {
  const parts = [season === null ? "" : `season ${season}`, episode === null ? "" : `episode ${episode}`];
  const label = parts.filter(Boolean).join(", ");
  return label.charAt(0).toUpperCase() + label.slice(1);
}

const EVERY = 10;

export const worthSaving = (saved: number, now: number): boolean => Math.abs(now - saved) >= EVERY;
