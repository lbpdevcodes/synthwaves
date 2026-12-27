// A song as the app's lists and player take it: its audio comes from /web/tracks/:id/audio, its cover
// from /web/covers/:cover_id, and its loudness gain sets the volume.
export interface Song {
  id: number;
  title: string;
  artist: string;
  artist_id: number;
  album: string;
  album_id: number;
  duration: number | null;
  has_audio: boolean;
  gain_db: number | null;
  cover_id: number | null;
}

// An album's cover, as SQL: its blob's id. A few records hold two attachments, and the lowest wins.
export const coverOf = (albumId: string) =>
  `(SELECT MIN("blob_id") FROM "active_storage_attachments" WHERE "record_type" = 'Album' AND "name" = 'cover_image' AND "record_id" = ${albumId})`;

// Whether a track has audio, as SQL. EXISTS, since a join would repeat a track with two attachments.
export const HAS_AUDIO = `EXISTS (SELECT 1 FROM "active_storage_attachments" WHERE "record_type" = 'Track' AND "name" = 'audio_file' AND "record_id" = "tracks"."id")`;

// The songs a clause picks and orders. It follows FROM tracks with its artist and album, so it may join,
// filter, order and limit; `binds` fill its placeholders.
export async function songs(db: D1Database, clause: string, ...binds: unknown[]): Promise<Song[]> {
  const { results } = await db
    .prepare(
      `SELECT "tracks"."id", "tracks"."title", "artists"."name" AS "artist", "tracks"."artist_id",
         "albums"."title" AS "album", "tracks"."album_id", "tracks"."duration", ${HAS_AUDIO} AS "has_audio",
         "tracks"."loudness_gain_db" AS "gain_db", ${coverOf(`"tracks"."album_id"`)} AS "cover_id"
       FROM "tracks"
       INNER JOIN "artists" ON "artists"."id" = "tracks"."artist_id"
       INNER JOIN "albums" ON "albums"."id" = "tracks"."album_id"
       ${clause}`,
    )
    .bind(...binds)
    .all<Omit<Song, "has_audio"> & { has_audio: number }>();
  return results.map((song) => ({ ...song, has_audio: song.has_audio === 1 }));
}
