import { literal } from "../db/literal";
import { recordOrphans } from "../storage/purges";

// What Rails' dependent: :destroy chains delete with tracks, albums and an artist, as statements over
// subselects of ids, children first, for one D1 batch (one transaction). A destroy leaves two things, as
// Rails does on its parity server:
// - blob rows, which ActiveStorage::PurgeJob would delete later;
// - tracks_search rows. TrackSearchIndexService.remove binds the id as text, and the index holds
//   integers, so it never matches. The Worker also removes its pending work and enrichment claims.

export function destroyTracks(db: D1Database, ids: string): D1PreparedStatement[] {
  const inTracks = (column: string) => `${column} IN (${ids})`;
  // Videos wait in pending_work too, under ids of their own.
  const tracksWork = `"record_type" = 'Track' AND ${inTracks(`"record_id"`)}`;
  return [
    // counter_cache: each playlist loses one per entry, and its updated_at stays.
    db.prepare(
      `UPDATE "playlists" SET "playlist_tracks_count" = COALESCE("playlist_tracks_count", 0) - (SELECT count(*) FROM "playlist_tracks" WHERE "playlist_tracks"."playlist_id" = "playlists"."id" AND ${inTracks(`"playlist_tracks"."track_id"`)}) WHERE "playlists"."id" IN (SELECT "playlist_id" FROM "playlist_tracks" WHERE ${inTracks(`"track_id"`)})`,
    ),
    db.prepare(`DELETE FROM "playlist_tracks" WHERE ${inTracks(`"track_id"`)}`),
    db.prepare(`DELETE FROM "play_histories" WHERE ${inTracks(`"track_id"`)}`),
    favoritesOf(db, "Track", ids),
    db.prepare(`DELETE FROM "taggings" WHERE "taggable_type" = 'Track' AND ${inTracks(`"taggable_id"`)}`),
    ...attachmentOf(db, "Track", "audio_file", ids),
    db.prepare(
      `DELETE FROM "enrichment_claims" WHERE "work_id" IN (SELECT "id" FROM "pending_work" WHERE ${tracksWork})`,
    ),
    db.prepare(`DELETE FROM "pending_work" WHERE ${tracksWork}`),
    db.prepare(`DELETE FROM "tracks" WHERE ${inTracks(`"id"`)}`),
  ];
}

// An album's tracks, whoever's they are, then its favorites and cover. Its taggings stay: Album has no
// taggings association.
export function destroyAlbums(db: D1Database, ids: string): D1PreparedStatement[] {
  return [
    ...destroyTracks(db, `SELECT "id" FROM "tracks" WHERE "album_id" IN (${ids})`),
    favoritesOf(db, "Album", ids),
    ...attachmentOf(db, "Album", "cover_image", ids),
    db.prepare(`DELETE FROM "albums" WHERE "id" IN (${ids})`),
  ];
}

// The artist's albums, then its tracks on other artists' albums, then its favorites. Its taggings stay.
export function destroyArtist(db: D1Database, id: number): D1PreparedStatement[] {
  return [
    ...destroyAlbums(db, `SELECT "id" FROM "albums" WHERE "artist_id" = ${literal(id)}`),
    ...destroyTracks(db, `SELECT "id" FROM "tracks" WHERE "artist_id" = ${literal(id)}`),
    favoritesOf(db, "Artist", `SELECT ${literal(id)}`),
    db.prepare(`DELETE FROM "artists" WHERE "id" = ${literal(id)}`),
  ];
}

const favoritesOf = (db: D1Database, type: string, ids: string) =>
  db.prepare(`DELETE FROM "favorites" WHERE "favorable_type" = '${type}' AND "favorable_id" IN (${ids})`);

// has_one_attached's attachment. has_one loads one row with no ORDER BY, which SQLite reads from the
// uniqueness index, so of a record's duplicate attachments only the one with the lowest blob_id goes.
// Its blob is recorded for the purge sweep first (recordOrphans).
export function attachmentOf(db: D1Database, type: "Track" | "Album", name: string, ids: string) {
  const attachment = `SELECT (SELECT "a"."id" FROM "active_storage_attachments" "a" WHERE "a"."record_type" = '${type}' AND "a"."record_id" = "r"."id" AND "a"."name" = '${name}' ORDER BY "a"."blob_id" LIMIT 1) FROM "${RECORD_TABLES[type]}" "r" WHERE "r"."id" IN (${ids})`;
  return [
    recordOrphans(db, attachment),
    db.prepare(`DELETE FROM "active_storage_attachments" WHERE "id" IN (${attachment})`),
  ];
}

const RECORD_TABLES = { Track: "tracks", Album: "albums" } as const;
