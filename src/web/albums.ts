import { coverOf, songs } from "./songs";

// Albums as tiles show them, with those holding no song left out.
const tiles = (
  clause: string,
) => `SELECT "albums"."id", "albums"."title", "artists"."name" AS "artist", "albums"."artist_id",
    "albums"."year", COUNT(*) AS "songs_count", "albums"."created_at" AS "added_at", ${coverOf(`"albums"."id"`)} AS "cover_id"
  FROM "albums" INNER JOIN "artists" ON "artists"."id" = "albums"."artist_id"
  INNER JOIN "tracks" ON "tracks"."album_id" = "albums"."id" ${clause}`;

// Every album of music, A to Z. A podcast's feed is an album too, but its show is found under Artists.
export async function listAlbums(db: D1Database, userId: number) {
  const { results } = await db
    .prepare(
      tiles(`WHERE "albums"."user_id" = ? AND "artists"."category" = 'music'
        GROUP BY "albums"."id" ORDER BY "albums"."title" COLLATE NOCASE, "albums"."id"`),
    )
    .bind(userId)
    .all();
  return results;
}

// An artist's own albums and those they sing on, newest first.
export async function artistAlbums(db: D1Database, artistId: number) {
  const { results } = await db
    .prepare(
      tiles(`WHERE "albums"."artist_id" = ?1 OR "albums"."id" IN (SELECT "album_id" FROM "tracks" WHERE "artist_id" = ?1)
        GROUP BY "albums"."id" ORDER BY "albums"."year" DESC, "albums"."title" COLLATE NOCASE, "albums"."id"`),
    )
    .bind(artistId)
    .all();
  return results;
}

// An album whole, or null when the visitor has none by that id. A song with no disc number is on the
// first, and one with no number comes last on its disc.
export async function findAlbum(db: D1Database, userId: number, id: number) {
  const album = await db
    .prepare(
      `SELECT "albums"."id", "title", "artists"."name" AS "artist", "artist_id", "year", ${coverOf(`"albums"."id"`)} AS "cover_id"
       FROM "albums" INNER JOIN "artists" ON "artists"."id" = "artist_id" WHERE "albums"."id" = ? AND "albums"."user_id" = ?`,
    )
    .bind(id, userId)
    .first();
  if (!album) return null;
  return {
    ...album,
    songs: await songs(
      db,
      `WHERE "tracks"."album_id" = ? ORDER BY COALESCE("tracks"."disc_number", 1), "tracks"."track_number" IS NULL, "tracks"."track_number", "tracks"."id"`,
      id,
    ),
  };
}
