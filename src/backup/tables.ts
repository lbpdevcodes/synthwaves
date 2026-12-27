// No imports: scripts/import-production.ts loads this under Node, which needs extensions src leaves off.

// The tables Rails' data lives in, parents before children, so a load meets every foreign key. The
// import (scripts/import-production.ts) loads them in this order too.
export const LIBRARY_TABLES = [
  "users",
  "api_keys",
  "sessions",
  "device_sign_ins",
  "smart_playlist_shuffles",
  "tags",
  "internet_radio_categories",
  "internet_radio_stations",
  "external_streams",
  "artists",
  "albums",
  "tracks",
  "playlists",
  "playlist_tracks",
  "favorites",
  "play_histories",
  "taggings",
  "folders",
  "videos",
  "video_subtitles",
  "video_playback_positions",
  "active_storage_blobs",
  "active_storage_attachments",
  "active_storage_variant_records",
];

// A folder's parent may have the higher id, so folders go by depth.
export const ROW_QUERIES: Record<string, string> = {
  folders: `WITH RECURSIVE tree(id, depth) AS (
      SELECT id, 0 FROM folders WHERE parent_id IS NULL
      UNION ALL SELECT f.id, tree.depth + 1 FROM folders f JOIN tree ON f.parent_id = tree.id)
    SELECT folders.* FROM folders JOIN tree USING (id) ORDER BY tree.depth, folders.id`,
};

// What a backup holds: the library, and the Worker's own work still to do. Rate limits and the API key
// check cache rebuild themselves. tracks_search is rebuilt from the tracks.
export const BACKUP_TABLES = [...LIBRARY_TABLES, "blob_purges", "pending_work"];

// What a backup leaves out, each rebuilt by itself: rate limits and the API key check cache refill as
// requests come, enrichment claims and run leases expire, and tracks_search (with its shadow tables)
// is rebuilt from the tracks.
export const UNBACKED_TABLES = [
  "rate_limits",
  "api_key_checks",
  "enrichment_claims",
  "enrichment_runs",
  "tracks_search",
];
