-- Copied from synthwaves' db/structure.sql (schema 20261208182635) so production rows import as they are.
-- Left out: users (0001), and the tables of dropped features: flipper_*, ahoy_*, maintenance_tasks_runs, downloads.
-- tracks_search is the FTS5 index Rails keeps in step from Track, Album and Artist callbacks (no triggers).
CREATE TABLE "sessions" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "user_id" integer NOT NULL, "ip_address" varchar, "user_agent" varchar, "created_at" datetime(6) NOT NULL, "updated_at" datetime(6) NOT NULL, CONSTRAINT "fk_rails_758836b4f0"
FOREIGN KEY ("user_id")
  REFERENCES "users" ("id")
);
CREATE INDEX "index_sessions_on_user_id" ON "sessions" ("user_id");
CREATE TABLE "api_keys" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "user_id" integer NOT NULL, "name" varchar NOT NULL, "client_id" varchar NOT NULL, "secret_key_digest" varchar NOT NULL, "expires_at" datetime(6), "last_used_at" datetime(6), "last_used_ip" varchar, "created_at" datetime(6) NOT NULL, "updated_at" datetime(6) NOT NULL, CONSTRAINT "fk_rails_32c28d0dc2"
FOREIGN KEY ("user_id")
  REFERENCES "users" ("id")
);
CREATE INDEX "index_api_keys_on_user_id" ON "api_keys" ("user_id");
CREATE UNIQUE INDEX "index_api_keys_on_client_id" ON "api_keys" ("client_id");
CREATE TABLE "active_storage_blobs" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "key" varchar NOT NULL, "filename" varchar NOT NULL, "content_type" varchar, "metadata" text, "service_name" varchar NOT NULL, "byte_size" bigint NOT NULL, "checksum" varchar, "created_at" datetime(6) NOT NULL);
CREATE UNIQUE INDEX "index_active_storage_blobs_on_key" ON "active_storage_blobs" ("key");
CREATE TABLE "active_storage_attachments" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "name" varchar NOT NULL, "record_type" varchar NOT NULL, "record_id" bigint NOT NULL, "blob_id" bigint NOT NULL, "created_at" datetime(6) NOT NULL, CONSTRAINT "fk_rails_c3b3935057"
FOREIGN KEY ("blob_id")
  REFERENCES "active_storage_blobs" ("id")
);
CREATE INDEX "index_active_storage_attachments_on_blob_id" ON "active_storage_attachments" ("blob_id");
CREATE UNIQUE INDEX "index_active_storage_attachments_uniqueness" ON "active_storage_attachments" ("record_type", "record_id", "name", "blob_id");
CREATE TABLE "active_storage_variant_records" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "blob_id" bigint NOT NULL, "variation_digest" varchar NOT NULL, CONSTRAINT "fk_rails_993965df05"
FOREIGN KEY ("blob_id")
  REFERENCES "active_storage_blobs" ("id")
);
CREATE UNIQUE INDEX "index_active_storage_variant_records_uniqueness" ON "active_storage_variant_records" ("blob_id", "variation_digest");
CREATE TABLE "playlists" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "name" varchar NOT NULL, "user_id" integer NOT NULL, "created_at" datetime(6) NOT NULL, "updated_at" datetime(6) NOT NULL, "playlist_tracks_count" integer DEFAULT 0 NOT NULL, CONSTRAINT "fk_rails_d67ef1eb45"
FOREIGN KEY ("user_id")
  REFERENCES "users" ("id")
);
CREATE INDEX "index_playlists_on_user_id" ON "playlists" ("user_id");
CREATE TABLE "playlist_tracks" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "playlist_id" integer NOT NULL, "track_id" integer NOT NULL, "position" integer NOT NULL, "created_at" datetime(6) NOT NULL, "updated_at" datetime(6) NOT NULL, CONSTRAINT "fk_rails_2ea000150b"
FOREIGN KEY ("playlist_id")
  REFERENCES "playlists" ("id")
, CONSTRAINT "fk_rails_6de46fb8a2"
FOREIGN KEY ("track_id")
  REFERENCES "tracks" ("id")
);
CREATE INDEX "index_playlist_tracks_on_playlist_id" ON "playlist_tracks" ("playlist_id");
CREATE INDEX "index_playlist_tracks_on_track_id" ON "playlist_tracks" ("track_id");
CREATE UNIQUE INDEX "index_playlist_tracks_on_playlist_id_and_position" ON "playlist_tracks" ("playlist_id", "position");
CREATE TABLE "favorites" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "user_id" integer NOT NULL, "favorable_type" varchar NOT NULL, "favorable_id" integer NOT NULL, "created_at" datetime(6) NOT NULL, "updated_at" datetime(6) NOT NULL, CONSTRAINT "fk_rails_d15744e438"
FOREIGN KEY ("user_id")
  REFERENCES "users" ("id")
);
CREATE INDEX "index_favorites_on_user_id" ON "favorites" ("user_id");
CREATE UNIQUE INDEX "index_favorites_on_user_id_and_favorable_type_and_favorable_id" ON "favorites" ("user_id", "favorable_type", "favorable_id");
CREATE TABLE "play_histories" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "user_id" integer NOT NULL, "track_id" integer NOT NULL, "played_at" datetime(6) NOT NULL, "created_at" datetime(6) NOT NULL, "updated_at" datetime(6) NOT NULL, CONSTRAINT "fk_rails_325b78ed95"
FOREIGN KEY ("user_id")
  REFERENCES "users" ("id")
, CONSTRAINT "fk_rails_f38895a0c7"
FOREIGN KEY ("track_id")
  REFERENCES "tracks" ("id")
);
CREATE INDEX "index_play_histories_on_user_id" ON "play_histories" ("user_id");
CREATE INDEX "index_play_histories_on_track_id" ON "play_histories" ("track_id");
CREATE INDEX "index_play_histories_on_user_id_and_played_at" ON "play_histories" ("user_id", "played_at");
CREATE TABLE "external_streams" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "user_id" integer NOT NULL, "name" varchar NOT NULL, "youtube_url" varchar, "youtube_video_id" varchar, "thumbnail_url" varchar, "description" text, "created_at" datetime(6) NOT NULL, "updated_at" datetime(6) NOT NULL, "source_type" varchar DEFAULT 'youtube' NOT NULL, "stream_url" varchar, "original_url" varchar, CONSTRAINT "fk_rails_0b9af78719"
FOREIGN KEY ("user_id")
  REFERENCES "users" ("id")
);
CREATE TABLE "internet_radio_categories" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "name" varchar NOT NULL, "slug" varchar NOT NULL, "stations_count" integer DEFAULT 0, "created_at" datetime(6) NOT NULL, "updated_at" datetime(6) NOT NULL);
CREATE UNIQUE INDEX "index_internet_radio_categories_on_name" ON "internet_radio_categories" ("name");
CREATE UNIQUE INDEX "index_internet_radio_categories_on_slug" ON "internet_radio_categories" ("slug");
CREATE TABLE "internet_radio_stations" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "uuid" varchar, "name" varchar NOT NULL, "stream_url" varchar NOT NULL, "homepage_url" varchar, "favicon_url" varchar, "country" varchar, "country_code" varchar, "language" varchar, "tags" varchar, "codec" varchar, "bitrate" integer, "votes" integer DEFAULT 0, "internet_radio_category_id" integer, "active" boolean DEFAULT TRUE, "created_at" datetime(6) NOT NULL, "updated_at" datetime(6) NOT NULL, CONSTRAINT "fk_rails_5454deec1d"
FOREIGN KEY ("internet_radio_category_id")
  REFERENCES "internet_radio_categories" ("id")
);
CREATE INDEX "index_internet_radio_stations_on_internet_radio_category_id" ON "internet_radio_stations" ("internet_radio_category_id");
CREATE UNIQUE INDEX "index_internet_radio_stations_on_uuid" ON "internet_radio_stations" ("uuid");
CREATE INDEX "index_internet_radio_stations_on_country_code" ON "internet_radio_stations" ("country_code");
CREATE INDEX "index_internet_radio_stations_on_active" ON "internet_radio_stations" ("active");
CREATE TABLE "videos" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "user_id" integer NOT NULL, "title" varchar NOT NULL, "description" text, "duration" float, "width" integer, "height" integer, "file_format" varchar, "file_size" bigint, "video_codec" varchar, "audio_codec" varchar, "bitrate" integer, "status" varchar DEFAULT 'processing' NOT NULL, "error_message" varchar, "created_at" datetime(6) NOT NULL, "updated_at" datetime(6) NOT NULL, "folder_id" integer, "season_number" integer, "episode_number" integer, "download_status" varchar, "download_error" varchar, "youtube_video_id" varchar, "audio_channels" integer, "video_type" varchar, "year" integer, "animated" boolean DEFAULT FALSE NOT NULL, CONSTRAINT "fk_rails_ba925d1105"
FOREIGN KEY ("user_id")
  REFERENCES "users" ("id")
, CONSTRAINT "fk_rails_e1fd47dbfa"
FOREIGN KEY ("folder_id")
  REFERENCES "folders" ("id")
);
CREATE INDEX "index_videos_on_user_id" ON "videos" ("user_id");
CREATE INDEX "index_videos_on_folder_id" ON "videos" ("folder_id");
CREATE INDEX "index_videos_on_folder_id_and_season_number_and_episode_number" ON "videos" ("folder_id", "season_number", "episode_number");
CREATE TABLE "tags" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "name" varchar NOT NULL, "tag_type" varchar NOT NULL, "created_at" datetime(6) NOT NULL, "updated_at" datetime(6) NOT NULL);
CREATE UNIQUE INDEX "index_tags_on_name_and_tag_type" ON "tags" ("name", "tag_type");
CREATE TABLE "taggings" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "tag_id" integer NOT NULL, "taggable_type" varchar NOT NULL, "taggable_id" bigint NOT NULL, "user_id" integer NOT NULL, "created_at" datetime(6) NOT NULL, "updated_at" datetime(6) NOT NULL, CONSTRAINT "fk_rails_9fcd2e236b"
FOREIGN KEY ("tag_id")
  REFERENCES "tags" ("id")
, CONSTRAINT "fk_rails_6f324377bd"
FOREIGN KEY ("user_id")
  REFERENCES "users" ("id")
);
CREATE INDEX "index_taggings_on_tag_id" ON "taggings" ("tag_id");
CREATE INDEX "index_taggings_on_user_id" ON "taggings" ("user_id");
CREATE UNIQUE INDEX "index_taggings_uniqueness" ON "taggings" ("tag_id", "taggable_type", "taggable_id", "user_id");
CREATE INDEX "index_taggings_on_taggable_type_and_taggable_id" ON "taggings" ("taggable_type", "taggable_id");
CREATE INDEX "index_videos_on_youtube_video_id" ON "videos" ("youtube_video_id");
CREATE VIRTUAL TABLE tracks_search USING fts5(track_title, artist_name, album_title, track_id UNINDEXED, tokenize='unicode61 remove_diacritics 2');
CREATE TABLE "artists" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "name" varchar NOT NULL, "image_url" varchar, "created_at" datetime(6) NOT NULL, "updated_at" datetime(6) NOT NULL, "category" varchar DEFAULT 'music' NOT NULL, "user_id" integer NOT NULL, "apple_music_storefront" varchar, "musicbrainz_artist_id" varchar);
CREATE INDEX "index_artists_on_category" ON "artists" ("category");
CREATE TABLE "albums" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "title" varchar NOT NULL, "artist_id" integer NOT NULL, "year" integer, "genre" varchar, "created_at" datetime(6) NOT NULL, "updated_at" datetime(6) NOT NULL, "youtube_playlist_url" varchar, "user_id" integer NOT NULL, "musicbrainz_release_id" varchar, CONSTRAINT "fk_rails_124a79559a"
FOREIGN KEY ("artist_id")
  REFERENCES "artists" ("id")
);
CREATE INDEX "index_albums_on_artist_id" ON "albums" ("artist_id");
CREATE UNIQUE INDEX "index_albums_on_artist_id_and_title" ON "albums" ("artist_id", "title");
CREATE TABLE "tracks" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "title" varchar NOT NULL, "album_id" integer NOT NULL, "artist_id" integer NOT NULL, "track_number" integer, "disc_number" integer DEFAULT 1, "duration" float, "file_format" varchar, "file_size" integer, "bitrate" integer, "created_at" datetime(6) NOT NULL, "updated_at" datetime(6) NOT NULL, "youtube_video_id" varchar, "lyrics" text, "download_status" varchar, "download_error" varchar, "user_id" integer NOT NULL, "apple_music_id" varchar, "isrc" varchar, "content_rating" varchar, "language" varchar, "release_year" integer, "enrichment_status" varchar, "enriched_at" datetime(6), "musicbrainz_recording_id" varchar, "musicbrainz_enrichment_status" varchar, "musicbrainz_enriched_at" datetime(6), "loudness_lufs" float, "loudness_gain_db" float, CONSTRAINT "fk_rails_d99a0cbd74"
FOREIGN KEY ("artist_id")
  REFERENCES "artists" ("id")
, CONSTRAINT "fk_rails_7c47d80164"
FOREIGN KEY ("album_id")
  REFERENCES "albums" ("id")
);
CREATE INDEX "index_tracks_on_album_id" ON "tracks" ("album_id");
CREATE INDEX "index_tracks_on_artist_id" ON "tracks" ("artist_id");
CREATE INDEX "index_tracks_on_album_id_and_disc_number_and_track_number" ON "tracks" ("album_id", "disc_number", "track_number");
CREATE INDEX "index_tracks_on_youtube_video_id" ON "tracks" ("youtube_video_id");
CREATE UNIQUE INDEX "index_artists_on_user_id_and_name" ON "artists" ("user_id", "name");
CREATE INDEX "index_albums_on_user_id" ON "albums" ("user_id");
CREATE INDEX "index_tracks_on_user_id" ON "tracks" ("user_id");
CREATE TABLE "video_playback_positions" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "user_id" integer NOT NULL, "video_id" integer NOT NULL, "position" float DEFAULT 0.0 NOT NULL, "created_at" datetime(6) NOT NULL, "updated_at" datetime(6) NOT NULL, CONSTRAINT "fk_rails_362a9c6c93"
FOREIGN KEY ("user_id")
  REFERENCES "users" ("id")
, CONSTRAINT "fk_rails_37e283a0b8"
FOREIGN KEY ("video_id")
  REFERENCES "videos" ("id")
);
CREATE INDEX "index_video_playback_positions_on_user_id" ON "video_playback_positions" ("user_id");
CREATE INDEX "index_video_playback_positions_on_video_id" ON "video_playback_positions" ("video_id");
CREATE UNIQUE INDEX "index_video_playback_positions_on_user_id_and_video_id" ON "video_playback_positions" ("user_id", "video_id");
CREATE INDEX "index_external_streams_on_user_id" ON "external_streams" ("user_id");
CREATE INDEX "index_tracks_on_apple_music_id" ON "tracks" ("apple_music_id");
CREATE INDEX "index_tracks_on_isrc" ON "tracks" ("isrc");
CREATE INDEX "index_tracks_on_language" ON "tracks" ("language");
CREATE INDEX "index_tracks_on_release_year" ON "tracks" ("release_year");
CREATE INDEX "index_tracks_on_enrichment_status" ON "tracks" ("enrichment_status");
CREATE INDEX "index_tracks_on_musicbrainz_recording_id" ON "tracks" ("musicbrainz_recording_id");
CREATE INDEX "index_tracks_on_musicbrainz_enrichment_status" ON "tracks" ("musicbrainz_enrichment_status");
CREATE INDEX "index_albums_on_musicbrainz_release_id" ON "albums" ("musicbrainz_release_id");
CREATE INDEX "index_artists_on_musicbrainz_artist_id" ON "artists" ("musicbrainz_artist_id");
CREATE TABLE "video_subtitles" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "video_id" integer NOT NULL, "label" varchar NOT NULL, "language" varchar, "kind" varchar DEFAULT 'subtitles' NOT NULL, "vtt" text NOT NULL, "created_at" datetime(6) NOT NULL, "updated_at" datetime(6) NOT NULL, CONSTRAINT "fk_rails_907f4cc7e5"
FOREIGN KEY ("video_id")
  REFERENCES "videos" ("id")
);
CREATE INDEX "index_video_subtitles_on_video_id" ON "video_subtitles" ("video_id");
CREATE UNIQUE INDEX "index_video_subtitles_on_video_id_and_label" ON "video_subtitles" ("video_id", "label");
CREATE TABLE "folders" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "user_id" integer NOT NULL, "name" varchar NOT NULL, "description" text, "created_at" datetime(6) NOT NULL, "updated_at" datetime(6) NOT NULL, "parent_id" integer, CONSTRAINT "fk_rails_2a04d378cf"
FOREIGN KEY ("user_id")
  REFERENCES "users" ("id")
, CONSTRAINT "fk_rails_58e285f76e"
FOREIGN KEY ("parent_id")
  REFERENCES "folders" ("id")
);
CREATE INDEX "index_folders_on_user_id" ON "folders" ("user_id");
CREATE INDEX "index_folders_on_parent_id" ON "folders" ("parent_id");
CREATE UNIQUE INDEX "index_folders_on_user_id_and_parent_id_and_name" ON "folders" ("user_id", "parent_id", "name");
CREATE INDEX "index_videos_on_user_id_and_video_type" ON "videos" ("user_id", "video_type");
CREATE TABLE "device_sign_ins" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "code" varchar NOT NULL, "secret_digest" varchar NOT NULL, "device_name" varchar NOT NULL, "user_id" integer, "expires_at" datetime(6) NOT NULL, "created_at" datetime(6) NOT NULL, "updated_at" datetime(6) NOT NULL, CONSTRAINT "fk_rails_9eb443e018"
FOREIGN KEY ("user_id")
  REFERENCES "users" ("id")
);
CREATE UNIQUE INDEX "index_device_sign_ins_on_code" ON "device_sign_ins" ("code");
CREATE UNIQUE INDEX "index_device_sign_ins_on_secret_digest" ON "device_sign_ins" ("secret_digest");
CREATE INDEX "index_device_sign_ins_on_user_id" ON "device_sign_ins" ("user_id");
CREATE INDEX "index_device_sign_ins_on_expires_at" ON "device_sign_ins" ("expires_at");
CREATE TABLE "smart_playlist_shuffles" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "user_id" integer NOT NULL, "list" varchar NOT NULL, "seed" integer NOT NULL, "created_at" datetime(6) NOT NULL, "updated_at" datetime(6) NOT NULL, CONSTRAINT "fk_rails_73da290c30"
FOREIGN KEY ("user_id")
  REFERENCES "users" ("id")
);
CREATE UNIQUE INDEX "index_smart_playlist_shuffles_on_user_id_and_list" ON "smart_playlist_shuffles" ("user_id", "list");
