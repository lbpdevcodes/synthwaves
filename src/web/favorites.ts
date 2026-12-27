import { railsTimestamp } from "../lib/rails-time";

// The visitor's favorite songs. The other clients read the same rows, by Subsonic's star and REST.
export async function favoriteTrackIds(db: D1Database, userId: number): Promise<number[]> {
  const { results } = await db
    .prepare(`SELECT "favorable_id" FROM "favorites" WHERE "user_id" = ? AND "favorable_type" = 'Track'`)
    .bind(userId)
    .all<{ favorable_id: number }>();
  return results.map(({ favorable_id }) => favorable_id);
}

// Adds a song of the visitor's, once. False when they have none by that id.
export async function addFavorite(db: D1Database, userId: number, trackId: number): Promise<boolean> {
  const track = await db
    .prepare(`SELECT "id" FROM "tracks" WHERE "id" = ? AND "user_id" = ?`)
    .bind(trackId, userId)
    .first();
  if (!track) return false;
  const now = railsTimestamp(new Date());
  await db
    .prepare(
      `INSERT INTO "favorites" ("user_id", "favorable_type", "favorable_id", "created_at", "updated_at")
       VALUES (?1, 'Track', ?2, ?3, ?3) ON CONFLICT DO NOTHING`,
    )
    .bind(userId, trackId, now)
    .run();
  return true;
}

export const removeFavorite = (db: D1Database, userId: number, trackId: number) =>
  db
    .prepare(`DELETE FROM "favorites" WHERE "user_id" = ? AND "favorable_type" = 'Track' AND "favorable_id" = ?`)
    .bind(userId, trackId)
    .run();
