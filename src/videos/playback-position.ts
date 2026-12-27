import { railsTimestamp } from "../lib/rails-time";
import { storedFloat } from "../rest/active-model";

// Where a user stopped in a video: one row a video, made or moved. An unchanged position writes nothing.
export async function storePlaybackPosition(db: D1Database, userId: number, videoId: number, position: number) {
  const saved = await db
    .prepare(`SELECT "id", "position" FROM "video_playback_positions" WHERE "user_id" = ? AND "video_id" = ? LIMIT 1`)
    .bind(userId, videoId)
    .first<{ id: number; position: number }>();
  const now = railsTimestamp(new Date());
  if (!saved)
    await db
      .prepare(
        `INSERT INTO "video_playback_positions" ("user_id", "video_id", "position", "created_at", "updated_at") VALUES (?, ?, ?, ?, ?)`,
      )
      .bind(userId, videoId, storedFloat(position), now, now)
      .run();
  else if (saved.position !== position)
    await db
      .prepare(`UPDATE "video_playback_positions" SET "position" = ?, "updated_at" = ? WHERE "id" = ?`)
      .bind(storedFloat(position), now, saved.id)
      .run();
}
