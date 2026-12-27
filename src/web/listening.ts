import { railsTimestamp } from "../lib/rails-time";
import { HAS_AUDIO, songs } from "./songs";
import { continuing } from "./videos";

// What the visitor plays, read from play_histories.
const SHOWN = 12;
const LATELY = 90 * 24 * 60 * 60 * 1000;
// Enough for a day's drive, and a queue the browser can keep.
const SHUFFLED = 500;

// The songs played last, each once.
const recentSongs = (db: D1Database, userId: number) =>
  songs(
    db,
    `INNER JOIN (SELECT "track_id", MAX("played_at") AS "played_at" FROM "play_histories" WHERE "user_id" = ?1 GROUP BY "track_id") AS "plays"
       ON "plays"."track_id" = "tracks"."id"
     WHERE "tracks"."user_id" = ?1 AND ${HAS_AUDIO} ORDER BY "plays"."played_at" DESC LIMIT ${SHOWN}`,
    userId,
  );

// The songs played most lately.
const topSongs = (db: D1Database, userId: number, now: Date) =>
  songs(
    db,
    `INNER JOIN (SELECT "track_id", COUNT(*) AS "count", MAX("played_at") AS "played_at" FROM "play_histories"
         WHERE "user_id" = ?1 AND "played_at" >= ?2 GROUP BY "track_id") AS "plays" ON "plays"."track_id" = "tracks"."id"
     WHERE "tracks"."user_id" = ?1 AND ${HAS_AUDIO} ORDER BY "plays"."count" DESC, "plays"."played_at" DESC LIMIT ${SHOWN}`,
    userId,
    railsTimestamp(new Date(now.getTime() - LATELY)),
  );

export async function home(db: D1Database, userId: number, now = new Date()) {
  const [recent, top, partWay] = await Promise.all([
    recentSongs(db, userId),
    topSongs(db, userId, now),
    continuing(db, userId),
  ]);
  return { recent_songs: recent, top_songs: top, continuing: partWay };
}

// Songs picked at random from all the visitor's music.
export const shuffledLibrary = (db: D1Database, userId: number) =>
  songs(
    db,
    `WHERE "tracks"."user_id" = ? AND "artists"."category" = 'music' AND ${HAS_AUDIO} ORDER BY RANDOM() LIMIT ${SHUFFLED}`,
    userId,
  );
