// POST /api/v1/youtube_imports (YoutubeAlbumImportService): reads a YouTube playlist through the Data API,
// files each video as a track, adds the tracks to a library playlist, and answers YoutubeImport#summary.
// bin/import_audio then pushes audio for the tracks the summary lists as missing it.
//
// Rails reads a playlist with yt-dlp when the user has no YouTube API key. A Worker can't run yt-dlp, so
// it refuses that user as YoutubeAPIService does a missing key.
import type { Context } from "hono";
import { decryptField } from "../crypto/field-encryption";
import { literal } from "../db/literal";
import { railsTimestamp } from "../lib/rails-time";
import { blank } from "../lib/ruby";
import { youtubeApi, YoutubeError, type PlaylistInfo } from "../youtube/api";
import { fileItems, type Category, type ImportItem } from "../youtube/filing";
import { playlistIdIn } from "../youtube/parsers";
import { castText } from "./active-model";
import type { SignedIn } from "./authentication";
import { addTracks } from "./playlist-entries";
import { present, RailsCrash, railsParams, type ParamHash, type ParamValue } from "./rails-params";
import { findOwned } from "./records";
import { json } from "./respond";

export async function createYoutubeImport(c: Context<SignedIn>): Promise<Response> {
  const params = await railsParams(c);
  const category = present(params.category) ? params.category : "music";
  try {
    const url = params.url;
    const playlistId = playlistIdIn(urlText(url));
    if (playlistId === null) throw new YoutubeError("Invalid YouTube playlist URL");
    const api = youtubeApi(c.env, await apiKey(c));
    const playlist = await api.playlistInfo(playlistId);
    const items = await importItems(api, playlistId);
    if (!items.length) return json({ error: "No videos found in that playlist" }, 422);

    const filed: Category = category === "podcast" ? "podcast" : "music";
    const trackIds = await fileItems(c, filed, url as string, playlist, items);
    const playlistRow = await libraryPlaylist(c, params, category === "music" ? playlist.title : null);
    if (playlistRow !== null) await addTracks(c.env.DB, playlistRow, trackIds, railsTimestamp(new Date()));
    return json(await summary(c, playlist, trackIds, playlistRow), 201);
  } catch (error) {
    if (error instanceof YoutubeError) return json({ error: error.message }, 422);
    throw error;
  }
}

// YoutubeUrlParser reads a string; a blank value is no URL, and anything else has no #match.
function urlText(url: ParamValue | undefined): string | null {
  if (!present(url)) return null;
  if (typeof url !== "string") throw new RailsCrash("undefined method 'match'");
  return url;
}

async function apiKey(c: Context<SignedIn>): Promise<string> {
  const stored = c.get("user").youtubeApiKey;
  const key = stored ? await decryptField(stored, c.env.FIELD_ENCRYPTION_KEY) : "";
  if (blank(key)) throw new YoutubeError("YouTube API key not configured");
  return key;
}

// The playlist's videos in order, each with its details; a video YouTube has no details for keeps nulls.
async function importItems(api: ReturnType<typeof youtubeApi>, playlistId: string): Promise<ImportItem[]> {
  const items = await api.playlistItems(playlistId);
  const details = new Map((await api.videoDetails(items.map((item) => item.videoId))).map((d) => [d.videoId, d]));
  return items.map((item) => {
    const detail = details.get(item.videoId);
    return {
      ...item,
      duration: detail?.duration ?? null,
      channelName: detail?.channelName ?? null,
      description: detail?.description ?? null,
    };
  });
}

// find_or_create_playlist: playlist_id's playlist, when no new name is given (none if the user has no such
// playlist); else the playlist named new_playlist_name, or the YouTube playlist's title for music, found
// by name or made.
async function libraryPlaylist(c: Context<SignedIn>, params: ParamHash, musicTitle: string | null) {
  if (!present(params.new_playlist_name) && present(params.playlist_id))
    return (await findOwned<{ id: number }>(c, "playlists", params.playlist_id))?.id ?? null;
  const name = present(params.new_playlist_name) ? scalarText(params.new_playlist_name!) : musicTitle;
  if (name === null || name === undefined) return null;
  const db = c.env.DB;
  const user = c.get("user").id;
  const found = await db
    .prepare(`SELECT "id" FROM "playlists" WHERE "user_id" = ? AND "name" = ? LIMIT 1`)
    .bind(user, name)
    .first<number>("id");
  if (found !== null) return found;
  if (blank(name)) throw new RailsCrash("Validation failed: Name can't be blank", 422);
  const now = railsTimestamp(new Date());
  return (await db
    .prepare(
      `INSERT INTO "playlists" ("name", "user_id", "created_at", "updated_at", "playlist_tracks_count") VALUES (?, ?, ?, ?, 0) RETURNING "id"`,
    )
    .bind(name, user, now, now)
    .first<number>("id"))!;
}

// A name cast as a string attribute casts it; a list or hash would be a query Rails can't make here.
function scalarText(value: ParamValue): string | null {
  if (typeof value === "object" && value !== null) throw new RailsCrash("a list or hash where a name belongs");
  return castText(value);
}

interface Filed {
  id: number;
  title: string;
  youtube_video_id: string | null;
  album_id: number;
  has_audio: number;
}

// YoutubeImport#summary. A video listed twice is in track_ids twice, and in missing_audio twice.
async function summary(c: Context<SignedIn>, playlist: PlaylistInfo, trackIds: number[], playlistId: number | null) {
  const { results } = await c.env.DB.prepare(
    `SELECT "id", "title", "youtube_video_id", "album_id", EXISTS (SELECT 1 FROM "active_storage_attachments"
     WHERE "record_type" = 'Track' AND "name" = 'audio_file' AND "record_id" = "tracks"."id") AS "has_audio"
     FROM "tracks" WHERE "id" IN (${[...new Set(trackIds)].map(literal).join(", ")})`,
  ).all<Filed>();
  const byId = new Map(results.map((track) => [track.id, track]));
  const tracks = trackIds.map((id) => byId.get(id)!);
  const albums = new Set(tracks.map((track) => track.album_id));
  const missing = tracks
    .filter((track) => !track.has_audio)
    .map((track) => ({ id: track.id, title: track.title, youtube_video_id: track.youtube_video_id }));
  return {
    album_id: albums.size === 1 ? [...albums][0] : null,
    playlist_id: playlistId,
    title: playlist.title,
    track_count: tracks.length,
    track_ids: trackIds,
    tracks_missing_audio: missing.length,
    missing_audio: missing,
  };
}
