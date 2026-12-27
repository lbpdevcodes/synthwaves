import { downcase, strip } from "../lib/ruby";
import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

// Mirrors migrations/, which mirror synthwaves' db/structure.sql.
export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  emailAddress: text("email_address").notNull(),
  passwordDigest: text("password_digest").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  admin: integer("admin", { mode: "boolean" }).notNull().default(false),
  name: text("name"),
  subsonicPassword: text("subsonic_password"),
  theme: text("theme").notNull().default("synthwave"),
  youtubeApiKey: text("youtube_api_key"),
});

export type User = typeof users.$inferSelect;

// Rails' User normalizes :email_address with strip.downcase, on save and in finders.
// User `normalizes :email_address, with: ->(e) { e.strip.downcase }`.
export const normalizeEmailAddress = (email: string) => downcase(strip(email));

export const artists = sqliteTable("artists", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  imageUrl: text("image_url"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  category: text("category").notNull().default("music"),
  userId: integer("user_id").notNull(),
  appleMusicStorefront: text("apple_music_storefront"),
  musicbrainzArtistId: text("musicbrainz_artist_id"),
});

export const albums = sqliteTable("albums", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  artistId: integer("artist_id").notNull(),
  year: integer("year"),
  genre: text("genre"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  youtubePlaylistUrl: text("youtube_playlist_url"),
  userId: integer("user_id").notNull(),
  musicbrainzReleaseId: text("musicbrainz_release_id"),
});

export const tracks = sqliteTable("tracks", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  albumId: integer("album_id").notNull(),
  artistId: integer("artist_id").notNull(),
  trackNumber: integer("track_number"),
  discNumber: integer("disc_number"),
  duration: real("duration"),
  fileFormat: text("file_format"),
  fileSize: integer("file_size"),
  bitrate: integer("bitrate"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  youtubeVideoId: text("youtube_video_id"),
  lyrics: text("lyrics"),
  downloadStatus: text("download_status"),
  downloadError: text("download_error"),
  userId: integer("user_id").notNull(),
  appleMusicId: text("apple_music_id"),
  isrc: text("isrc"),
  contentRating: text("content_rating"),
  language: text("language"),
  releaseYear: integer("release_year"),
  enrichmentStatus: text("enrichment_status"),
  enrichedAt: text("enriched_at"),
  musicbrainzRecordingId: text("musicbrainz_recording_id"),
  musicbrainzEnrichmentStatus: text("musicbrainz_enrichment_status"),
  musicbrainzEnrichedAt: text("musicbrainz_enriched_at"),
  loudnessLufs: real("loudness_lufs"),
  loudnessGainDb: real("loudness_gain_db"),
});

export const activeStorageAttachments = sqliteTable("active_storage_attachments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  blobId: integer("blob_id").notNull(),
  createdAt: text("created_at").notNull(),
  name: text("name").notNull(),
  recordId: integer("record_id").notNull(),
  recordType: text("record_type").notNull(),
});

export const favorites = sqliteTable("favorites", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").notNull(),
  favorableType: text("favorable_type").notNull(),
  favorableId: integer("favorable_id").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const apiKeys = sqliteTable("api_keys", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").notNull(),
  name: text("name").notNull(),
  clientId: text("client_id").notNull(),
  secretKeyDigest: text("secret_key_digest").notNull(),
  expiresAt: text("expires_at"),
  lastUsedAt: text("last_used_at"),
  lastUsedIp: text("last_used_ip"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});
