import { literal } from "../db/literal";

// Subsonic::PlaylistTotals: each stored playlist's playable entries, counted and their lengths added
// up, for all of a user's playlists in one grouped statement. A track listed twice counts twice.
export async function playlistTotals(db: D1Database, userId: number): Promise<Map<number, [number, number]>> {
  const rows = await db
    .prepare(
      `SELECT "playlist_tracks"."playlist_id", COUNT(*), SUM(tracks.duration) FROM "playlist_tracks"
       INNER JOIN "tracks" ON "tracks"."id" = "playlist_tracks"."track_id"
       INNER JOIN "active_storage_attachments" ON "active_storage_attachments"."record_type" = 'Track'
         AND "active_storage_attachments"."name" = 'audio_file' AND "active_storage_attachments"."record_id" = "tracks"."id"
       WHERE "playlist_tracks"."playlist_id" IN (SELECT "playlists"."id" FROM "playlists" WHERE "playlists"."user_id" = ${literal(userId)})
       GROUP BY "playlist_tracks"."playlist_id"`,
    )
    .raw<[number, number, number | null]>();
  return new Map(rows.map(([id, songCount, duration]) => [id, [songCount, truncatedSum(duration)]]));
}

// SUM(duration).to_i: nil (nothing to add) is 0, and a fraction is dropped.
export const truncatedSum = (sum: number | null) => Math.trunc(sum ?? 0);
