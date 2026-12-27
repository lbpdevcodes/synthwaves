// Rows for tests, inserted straight into the test D1. Each returns the new row's id.
import { env } from "cloudflare:test";

const NOW = "2026-12-01 10:00:00.000000";

async function insert(table: string, row: Record<string, unknown>): Promise<number> {
  const columns = Object.keys(row);
  const statement = `INSERT INTO "${table}" (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")}) RETURNING id`;
  const inserted = await env.DB.prepare(statement)
    .bind(...Object.values(row))
    .first<{ id: number }>();
  return inserted!.id;
}

// Children first, so foreign keys never block a delete.
const TABLES = [
  "smart_playlist_shuffles",
  "playlist_tracks",
  "playlists",
  "video_playback_positions",
  "video_subtitles",
  "taggings",
  "tags",
  "videos",
  "folders",
  "favorites",
  "external_streams",
  "play_histories",
  "active_storage_attachments",
  "active_storage_blobs",
  "tracks",
  "albums",
  "artists",
  "api_keys",
  "sessions",
  "users",
  "rate_limits",
  "blob_purges",
  "enrichment_claims",
  "enrichment_runs",
  "pending_work",
  "tracks_search",
];

export async function resetLibrary(): Promise<void> {
  for (const table of TABLES) await env.DB.prepare(`DELETE FROM "${table}"`).run();
}

export const createUser = (email: string, subsonicPassword: string) =>
  insert("users", {
    email_address: email,
    password_digest: "digest",
    subsonic_password: subsonicPassword,
    created_at: NOW,
    updated_at: NOW,
  });

export const createArtist = (
  userId: number,
  name: string,
  category: "music" | "podcast" = "music",
  extra: Record<string, unknown> = {},
) => insert("artists", { user_id: userId, name, category, created_at: NOW, updated_at: NOW, ...extra });

export const createAlbum = (userId: number, artistId: number, title: string, extra: Record<string, unknown> = {}) =>
  insert("albums", { user_id: userId, artist_id: artistId, title, created_at: NOW, updated_at: NOW, ...extra });

export const createTrack = (
  userId: number,
  albumId: number,
  artistId: number,
  title: string,
  extra: Record<string, unknown> = {},
) =>
  insert("tracks", {
    user_id: userId,
    album_id: albumId,
    artist_id: artistId,
    title,
    created_at: NOW,
    updated_at: NOW,
    ...extra,
  });

// Gives a track its audio, which is what makes it playable ("streamable" in Rails).
// A second call gives it a second audio attachment, which production holds for a few tracks.
export async function attachAudio(trackId: number, key = `audio-${trackId}`): Promise<void> {
  const blobId = await insert("active_storage_blobs", {
    key,
    filename: "song.mp3",
    byte_size: 1,
    service_name: "linode",
    created_at: NOW,
  });
  await insert("active_storage_attachments", {
    name: "audio_file",
    record_type: "Track",
    record_id: trackId,
    blob_id: blobId,
    created_at: NOW,
  });
}

export const favorite = (userId: number, type: string, id: number, createdAt: string) =>
  insert("favorites", {
    user_id: userId,
    favorable_type: type,
    favorable_id: id,
    created_at: createdAt,
    updated_at: createdAt,
  });

export const createPlaylist = (userId: number, name: string, extra: Record<string, unknown> = {}) =>
  insert("playlists", { user_id: userId, name, created_at: NOW, updated_at: NOW, ...extra });

// A playlist entry, counted in playlists.playlist_tracks_count as Rails' counter_cache counts it.
export async function addToPlaylist(playlistId: number, trackId: number, position: number): Promise<number> {
  const id = await insert("playlist_tracks", {
    playlist_id: playlistId,
    track_id: trackId,
    position,
    created_at: NOW,
    updated_at: NOW,
  });
  await env.DB.prepare("UPDATE playlists SET playlist_tracks_count = playlist_tracks_count + 1 WHERE id = ?")
    .bind(playlistId)
    .run();
  return id;
}

// A saved Shuffle of All Tracks, Podcasts or Favorites.
export const saveShuffle = (userId: number, list: string, seed: number) =>
  insert("smart_playlist_shuffles", { user_id: userId, list, seed, created_at: NOW, updated_at: NOW });

export const createFolder = (userId: number, name: string, extra: Record<string, unknown> = {}) =>
  insert("folders", { user_id: userId, name, created_at: NOW, updated_at: NOW, ...extra });

// A ready video unless extra says otherwise.
export const createVideo = (userId: number, title: string, extra: Record<string, unknown> = {}) =>
  insert("videos", { user_id: userId, title, status: "ready", created_at: NOW, updated_at: NOW, ...extra });

// Tags the video with a genre, making the genre tag when it is new.
export const createTag = (name: string, tagType = "genre") =>
  insert("tags", { name, tag_type: tagType, created_at: NOW, updated_at: NOW });

export const recordPlay = (userId: number, trackId: number, playedAt: string) =>
  insert("play_histories", {
    user_id: userId,
    track_id: trackId,
    played_at: playedAt,
    created_at: playedAt,
    updated_at: playedAt,
  });

// Tags any record, finding or making the tag. Returns the tagging's id.
export async function tag(
  userId: number,
  taggable: { type: "Track" | "Album" | "Artist" | "Video"; id: number },
  name: string,
  tagType = "genre",
): Promise<number> {
  const tagId =
    (
      await env.DB.prepare(`SELECT id FROM tags WHERE name = ? AND tag_type = ?`)
        .bind(name, tagType)
        .first<{ id: number }>()
    )?.id ?? (await insert("tags", { name, tag_type: tagType, created_at: NOW, updated_at: NOW }));
  return insert("taggings", {
    tag_id: tagId,
    taggable_type: taggable.type,
    taggable_id: taggable.id,
    user_id: userId,
    created_at: NOW,
    updated_at: NOW,
  });
}

export async function tagGenre(userId: number, videoId: number, name: string): Promise<void> {
  await tag(userId, { type: "Video", id: videoId }, name);
}

// A track's row in the FTS5 index, as Rails' SearchIndexable writes it.
export const indexTrack = (trackId: number, title: string, artist: string, album: string) =>
  env.DB.prepare("INSERT INTO tracks_search (track_title, artist_name, album_title, track_id) VALUES (?, ?, ?, ?)")
    .bind(title, artist, album, String(trackId))
    .run();

export const addSubtitle = (videoId: number, label: string, extra: Record<string, unknown> = {}) =>
  insert("video_subtitles", { video_id: videoId, label, vtt: "WEBVTT\n", created_at: NOW, updated_at: NOW, ...extra });

export const savePosition = (userId: number, videoId: number, position: number) =>
  insert("video_playback_positions", {
    user_id: userId,
    video_id: videoId,
    position,
    created_at: NOW,
    updated_at: NOW,
  });

export const createExternalStream = (userId: number, name: string, extra: Record<string, unknown> = {}) =>
  insert("external_streams", { user_id: userId, name, created_at: NOW, updated_at: NOW, ...extra });

// Attaches a file to any record, as has_one_attached does (record_type, name).
export async function attach(
  recordType: string,
  recordId: number,
  name: string,
  blob: { key: string; filename: string; content_type?: string },
): Promise<void> {
  const blobId = await insert("active_storage_blobs", {
    byte_size: 1,
    service_name: "linode",
    created_at: NOW,
    ...blob,
  });
  await insert("active_storage_attachments", {
    name,
    record_type: recordType,
    record_id: recordId,
    blob_id: blobId,
    created_at: NOW,
  });
}
