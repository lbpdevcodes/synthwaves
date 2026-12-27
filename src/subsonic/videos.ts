import { RailsCrash } from "../rest/rails-params";
import { idLiterals } from "../db/id-list";
import { literal } from "../db/literal";
import { iso8601 } from "../lib/rails-time";
import { RubyFloat, compact, integerForWhere, toF, toI } from "../lib/ruby";
import { storePlaybackPosition } from "../videos/playback-position";
import { SubsonicError, ok } from "./envelope";
import type { Request } from "./methods";
import type { XmlHash } from "./xml";

export type VideoRow = {
  id: number;
  title: string;
  description: string | null;
  duration: number | null;
  width: number | null;
  height: number | null;
  file_size: number | null;
  file_format: string | null;
  folder_id: number | null;
  episode_number: number | null;
  season_number: number | null;
  video_type: string | null;
  year: number | null;
  created_at: string;
};

// video_controller.rb#get_videos: the ready videos, in the order of Rails' unordered statement.
export async function getVideos({ db, user, params }: Request): Promise<XmlHash> {
  const folderId = params.present("folderId");
  const query = params.present("query");
  const rows = await db
    .prepare(
      `SELECT "videos".* FROM "videos" WHERE "videos"."user_id" = ${literal(user.id)} AND "videos"."status" = 'ready'
       ${folderId === undefined ? "" : `AND "videos"."folder_id" = ${literal(integerForWhere(folderId))}`}
       ${query === undefined ? "" : `AND (title LIKE ${literal(`%${query}%`)})`}`,
    )
    .all<VideoRow>();
  return ok({ videos: { video: await videoEntries(db, rows.results) } });
}

// video_controller.rb#get_video: any of the user's videos, with its subtitle tracks (to_detail).
export async function getVideo({ db, user, params }: Request): Promise<XmlHash> {
  const video = await findVideo(db, user.id, params.get("id"), "Video not found");
  const subtitles = await db
    .prepare(
      `SELECT "video_subtitles"."id", "video_subtitles"."label", "video_subtitles"."language", "video_subtitles"."kind"
       FROM "video_subtitles" WHERE "video_subtitles"."video_id" = ${literal(video.id)} ORDER BY "video_subtitles"."label" ASC`,
    )
    .all<{ id: number; label: string; language: string | null; kind: string | null }>();
  const [entry] = await videoEntries(db, [video]);
  const tracks = subtitles.results.map((subtitle) => compact({ ...subtitle, id: String(subtitle.id) }));
  return ok({ video: { ...entry, subtitles: tracks } });
}

// video_controller.rb#get_video_subtitle: one track's WebVTT, as the file itself.
export async function getVideoSubtitle({ db, user, params }: Request): Promise<Response> {
  const video = await findVideo(db, user.id, params.get("videoId"), "Subtitle not found");
  const subtitle = await db
    .prepare(
      `SELECT "video_subtitles"."vtt" FROM "video_subtitles" WHERE "video_subtitles"."video_id" = ${literal(video.id)}
       AND "video_subtitles"."id" = ${literal(toI(params.get("id")))} LIMIT 1`,
    )
    .first<{ vtt: string }>();
  if (!subtitle) throw new SubsonicError(70, "Subtitle not found");
  return new Response(subtitle.vtt, { headers: { "content-type": "text/vtt; charset=utf-8" } });
}

// video_controller.rb#save_playback_position: position (String#to_f) saved for the user's video, made or
// moved; a negative one fails as RecordInvalid does. An unchanged position writes nothing.
export async function savePlaybackPosition({ db, user, params }: Request): Promise<XmlHash> {
  const video = await findVideo(db, user.id, params.get("id"), "Video not found");
  const position = toF(params.get("position") ?? "");
  if (!(position >= 0)) throw new RailsCrash("Validation failed: Position must be greater than or equal to 0", 422);
  await storePlaybackPosition(db, user.id, video.id, position);
  return ok();
}

// video_controller.rb#get_playback_position: the saved position, or 0.
export async function getPlaybackPosition({ db, user, params }: Request): Promise<XmlHash> {
  const video = await findVideo(db, user.id, params.get("id"), "Video not found");
  const saved = await db
    .prepare(
      `SELECT "video_playback_positions"."position" FROM "video_playback_positions"
       WHERE "video_playback_positions"."user_id" = ${literal(user.id)} AND "video_playback_positions"."video_id" = ${literal(video.id)} LIMIT 1`,
    )
    .first<{ position: number | null }>();
  const position = saved?.position == null ? 0 : new RubyFloat(saved.position);
  return ok({ playbackPosition: { id: String(video.id), position } });
}

// current_user.videos.find(id), whatever its status.
async function findVideo(db: D1Database, userId: number, id: string | undefined, notFound: string): Promise<VideoRow> {
  const video = await db
    .prepare(
      `SELECT "videos".* FROM "videos" WHERE "videos"."user_id" = ${literal(userId)} AND "videos"."id" = ${literal(toI(id))} LIMIT 1`,
    )
    .first<VideoRow>();
  if (!video) throw new SubsonicError(70, notFound);
  return video;
}

// Subsonic::VideoSerializer.to_entry for each video, with its folder's name and its genres.
export async function videoEntries(db: D1Database, videos: VideoRow[]): Promise<XmlHash[]> {
  const folders = await folderNames(db, videos);
  const genres = await genreNames(db, videos);
  return videos.map((video) =>
    compact({
      id: String(video.id),
      title: video.title,
      description: video.description,
      duration: video.duration === null ? null : Math.trunc(video.duration),
      width: video.width,
      height: video.height,
      size: video.file_size,
      contentType: "video/mp4",
      fileFormat: video.file_format,
      folderId: video.folder_id === null ? null : String(video.folder_id),
      folderName: video.folder_id === null ? null : (folders.get(video.folder_id) ?? null),
      episodeNumber: video.episode_number,
      seasonNumber: video.season_number,
      videoType: video.video_type,
      year: video.year,
      genres: genres.get(video.id)?.sort(byCodePoint) ?? null,
      created: iso8601(video.created_at),
    }),
  );
}

async function folderNames(db: D1Database, videos: VideoRow[]): Promise<Map<number, string>> {
  const ids = videos.flatMap((video) => (video.folder_id === null ? [] : [video.folder_id]));
  const rows = await db
    .prepare(`SELECT "folders"."id", "folders"."name" FROM "folders" WHERE "folders"."id" IN (${idLiterals(ids)})`)
    .raw<[number, string]>();
  return new Map(rows);
}

// Each video's genre tag names (Video#genre_names); a video with none is left out.
async function genreNames(db: D1Database, videos: VideoRow[]): Promise<Map<number, string[]>> {
  const rows = await db
    .prepare(
      `SELECT "taggings"."taggable_id", "tags"."name" FROM "taggings" INNER JOIN "tags" ON "tags"."id" = "taggings"."tag_id"
       WHERE "taggings"."taggable_type" = 'Video' AND "tags"."tag_type" = 'genre'
       AND "taggings"."taggable_id" IN (${idLiterals(videos.map((video) => video.id))})`,
    )
    .raw<[number, string]>();
  const names = Map.groupBy(rows, ([videoId]) => videoId);
  return new Map([...names].map(([videoId, pairs]) => [videoId, pairs.map(([, name]) => name)]));
}

// Ruby's String#<=> compares bytes, and UTF-8 bytes sort as code points do (UTF-16 units don't).
function byCodePoint(a: string, b: string): number {
  const [x, y] = [[...a], [...b]];
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const difference = x[i]!.codePointAt(0)! - y[i]!.codePointAt(0)!;
    if (difference !== 0) return difference;
  }
  return x.length - y.length;
}
