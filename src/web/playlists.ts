import { coverOf, songs, type Song } from "./songs";

// A playlist in the list. Favorites is the visitor's favorite songs, listed as a playlist.
export interface ListedPlaylist {
  id: number | "favorites";
  name: string;
  tracks_count: number;
  cover_ids: number[];
  last_played_at: string | null;
}

const FAVORITES = { id: "favorites", name: "Favorites" } as const;

type Row = Omit<ListedPlaylist, "cover_ids"> & { cover_ids: string };

const listed = (row: Row): ListedPlaylist => ({ ...row, cover_ids: JSON.parse(row.cover_ids) as number[] });

// Favorites when there are any, then every playlist, A to Z.
export async function listPlaylists(db: D1Database, userId: number): Promise<ListedPlaylist[]> {
  const [favorites, playlists] = await Promise.all([favoritesEntry(db, userId), storedPlaylists(db, userId)]);
  return favorites.tracks_count > 0 ? [favorites, ...playlists] : playlists;
}

// A playlist whole, in its order, or null when the visitor has none by that id.
export async function findPlaylist(db: D1Database, userId: number, id: string) {
  if (id === FAVORITES.id) return { ...FAVORITES, tracks: await favoriteSongs(db, userId) };
  const playlist = await db
    .prepare(`SELECT "id", "name" FROM "playlists" WHERE "id" = ? AND "user_id" = ?`)
    .bind(Number(id) || 0, userId)
    .first<{ id: number; name: string }>();
  return playlist && { ...playlist, tracks: await playlistSongs(db, playlist.id) };
}

const playlistSongs = (db: D1Database, playlistId: number): Promise<Song[]> =>
  songs(
    db,
    `INNER JOIN "playlist_tracks" ON "playlist_tracks"."track_id" = "tracks"."id"
     WHERE "playlist_tracks"."playlist_id" = ? ORDER BY "playlist_tracks"."position", "playlist_tracks"."id"`,
    playlistId,
  );

const favoriteSongs = (db: D1Database, userId: number): Promise<Song[]> =>
  songs(
    db,
    `INNER JOIN "favorites" ON "favorites"."favorable_type" = 'Track' AND "favorites"."favorable_id" = "tracks"."id"
     WHERE "favorites"."user_id" = ? ORDER BY "favorites"."created_at" DESC, "favorites"."id" DESC`,
    userId,
  );

// The first four different covers of each list, in its order, as JSON arrays. `entries` answers
// list_id, album_id and place, one row a song.
const firstCovers = (entries: string) => `
  "covers" AS (SELECT "list_id", ${coverOf(`"album_id"`)} AS "cover_id", MIN("place") AS "place"
    FROM (${entries}) GROUP BY "list_id", "cover_id"),
  "mosaics" AS (SELECT "list_id", json_group_array("cover_id") AS "cover_ids" FROM (
      SELECT *, ROW_NUMBER() OVER (PARTITION BY "list_id" ORDER BY "place") AS "nth"
      FROM "covers" WHERE "cover_id" IS NOT NULL ORDER BY "list_id", "place")
    WHERE "nth" <= 4 GROUP BY "list_id")`;

// Nothing records which playlist a play came from, so a playlist was last played when a song on it was.
async function storedPlaylists(db: D1Database, userId: number): Promise<ListedPlaylist[]> {
  const { results } = await db
    .prepare(
      `WITH "entries" AS (SELECT "playlist_id" AS "list_id", "track_id", "album_id", "position" AS "place"
         FROM "playlist_tracks" INNER JOIN "tracks" ON "tracks"."id" = "playlist_tracks"."track_id"
         WHERE "playlist_id" IN (SELECT "id" FROM "playlists" WHERE "user_id" = ?1)),
       "plays" AS (SELECT "track_id", MAX("played_at") AS "played_at" FROM "play_histories" WHERE "user_id" = ?1 GROUP BY "track_id"),
       "last_plays" AS (SELECT "list_id", MAX("played_at") AS "played_at"
         FROM "entries" INNER JOIN "plays" USING ("track_id") GROUP BY "list_id"),
       ${firstCovers(`SELECT * FROM "entries"`)}
       SELECT "id", "name", "playlist_tracks_count" AS "tracks_count", COALESCE("cover_ids", '[]') AS "cover_ids",
         "last_plays"."played_at" AS "last_played_at"
       FROM "playlists" LEFT JOIN "mosaics" ON "mosaics"."list_id" = "id" LEFT JOIN "last_plays" ON "last_plays"."list_id" = "id"
       WHERE "user_id" = ?1 ORDER BY "name" COLLATE NOCASE, "id"`,
    )
    .bind(userId)
    .all<Row>();
  return results.map(listed);
}

async function favoritesEntry(db: D1Database, userId: number): Promise<ListedPlaylist> {
  const row = await db
    .prepare(
      `WITH "entries" AS (SELECT 1 AS "list_id", "tracks"."id" AS "track_id", "album_id",
           ROW_NUMBER() OVER (ORDER BY "favorites"."created_at" DESC, "favorites"."id" DESC) AS "place"
         FROM "favorites" INNER JOIN "tracks" ON "tracks"."id" = "favorites"."favorable_id"
         WHERE "favorites"."user_id" = ?1 AND "favorable_type" = 'Track'),
       ${firstCovers(`SELECT * FROM "entries"`)}
       SELECT (SELECT COUNT(*) FROM "entries") AS "tracks_count",
         COALESCE((SELECT "cover_ids" FROM "mosaics"), '[]') AS "cover_ids",
         (SELECT MAX("played_at") FROM "play_histories" WHERE "user_id" = ?1
            AND "track_id" IN (SELECT "track_id" FROM "entries")) AS "last_played_at"`,
    )
    .bind(userId)
    .first<Omit<Row, "id" | "name">>();
  return listed({ ...FAVORITES, ...row! });
}
