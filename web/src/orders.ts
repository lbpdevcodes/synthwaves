interface Played {
  id: number | string;
  last_played_at: string | null;
}

// The last played first, then what was never played, as it came. Favorites stays at the top.
export const recentlyPlayedFirst = <T extends Played>(items: T[]): T[] =>
  items.toSorted(
    (a, b) =>
      Number(b.id === "favorites") - Number(a.id === "favorites") ||
      (b.last_played_at ?? "").localeCompare(a.last_played_at ?? ""),
  );

export const mostPlayedFirst = <T extends { plays_count: number }>(items: T[]): T[] =>
  items.toSorted((a, b) => b.plays_count - a.plays_count);

export const newestFirst = <T extends { added_at: string }>(items: T[]): T[] =>
  items.toSorted((a, b) => b.added_at.localeCompare(a.added_at));
