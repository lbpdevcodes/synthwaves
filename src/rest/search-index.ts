// TrackSearchIndexService.update for each track a condition names, in id order: the title, its artist's
// name and its album's title, with the id as an integer. Its remove binds the id as text, and the index
// stores integers, so it never matches: each track gains a row and keeps its old ones (SYN-152).
export const reindexTracks = (db: D1Database, where: string): D1PreparedStatement =>
  db.prepare(
    `INSERT INTO "tracks_search" ("track_title", "artist_name", "album_title", "track_id") SELECT "tracks"."title", "artists"."name", "albums"."title", "tracks"."id" FROM "tracks" JOIN "artists" ON "artists"."id" = "tracks"."artist_id" JOIN "albums" ON "albums"."id" = "tracks"."album_id" WHERE ${where} ORDER BY "tracks"."id"`,
  );
