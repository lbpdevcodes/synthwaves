import { crc32 } from "../lib/crc32";
import { literal } from "../db/literal";

// SmartPlaylistShuffle: a saved Shuffle of a list the server computes. Each track's place is a hash
// of the seed and its id, so the shuffle survives new members, and repeats stay side by side.
export function arrange(ids: number[], seed: number): number[] {
  const keyed = ids.map((id) => ({ id, key: crc32(`${seed}:${id}`) }));
  return keyed.sort((a, b) => a.key - b.key || a.id - b.id).map(({ id }) => id);
}

// These ids in the order of the user's shuffle of the list, or as given when it isn't shuffled.
export async function arrangeSaved(db: D1Database, userId: number, list: string, ids: number[]): Promise<number[]> {
  const shuffle = await db
    .prepare(
      `SELECT "smart_playlist_shuffles"."seed" FROM "smart_playlist_shuffles"
       WHERE "smart_playlist_shuffles"."user_id" = ${literal(userId)} AND "smart_playlist_shuffles"."list" = ${literal(list)} LIMIT 1`,
    )
    .first<{ seed: number }>();
  return shuffle ? arrange(ids, shuffle.seed) : ids;
}
