import { artistAlbums } from "./albums";
import { coverOf, songs } from "./songs";

// Every artist with a song, A to Z. None has a photo, so each wears the cover of their album played
// most, then the newest.
export async function listArtists(db: D1Database, userId: number) {
  const { results } = await db
    .prepare(
      `WITH "plays" AS (SELECT "track_id", COUNT(*) AS "plays" FROM "play_histories" WHERE "user_id" = ?1 GROUP BY "track_id"),
       "by_album" AS (SELECT "artist_id", "album_id", COUNT(*) AS "songs", COALESCE(SUM("plays"), 0) AS "plays"
         FROM "tracks" LEFT JOIN "plays" ON "plays"."track_id" = "tracks"."id"
         WHERE "tracks"."user_id" = ?1 GROUP BY "artist_id", "album_id"),
       "covers" AS (SELECT "artist_id", "cover_id", ROW_NUMBER() OVER (PARTITION BY "artist_id" ORDER BY "plays" DESC, "album_id" DESC) AS "nth"
         FROM (SELECT *, ${coverOf(`"album_id"`)} AS "cover_id" FROM "by_album") WHERE "cover_id" IS NOT NULL),
       "totals" AS (SELECT "artist_id", SUM("songs") AS "songs_count", SUM("plays") AS "plays_count" FROM "by_album" GROUP BY "artist_id")
       SELECT "id", "name", "category", "songs_count", "plays_count", "cover_id"
       FROM "artists" INNER JOIN "totals" ON "totals"."artist_id" = "id"
       LEFT JOIN "covers" ON "covers"."artist_id" = "id" AND "nth" = 1
       ORDER BY "name" COLLATE NOCASE, "id"`,
    )
    .bind(userId)
    .all();
  return results;
}

// A musician's songs come most played first, and a podcast's episodes newest first.
const SONG_ORDER: Record<string, string> = {
  music: `(SELECT COUNT(*) FROM "play_histories" WHERE "track_id" = "tracks"."id") DESC, "albums"."year" DESC, "tracks"."title", "tracks"."id"`,
  podcast: `"tracks"."created_at" DESC, "tracks"."id" DESC`,
};

// An artist with their songs and albums, or null when the visitor has none by that id.
export async function findArtist(db: D1Database, userId: number, id: number) {
  const artist = await db
    .prepare(`SELECT "id", "name", "category" FROM "artists" WHERE "id" = ? AND "user_id" = ?`)
    .bind(id, userId)
    .first<{ id: number; name: string; category: string }>();
  if (!artist) return null;
  const order = SONG_ORDER[artist.category] ?? SONG_ORDER.music;
  const [theirs, albums] = await Promise.all([
    songs(db, `WHERE "tracks"."artist_id" = ? ORDER BY ${order}`, id),
    artistAlbums(db, id),
  ]);
  return { ...artist, songs: theirs, albums };
}
