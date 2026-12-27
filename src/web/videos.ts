import { attachedBlob } from "../storage/attachments";
import { fileUrl } from "../storage/files";
import { storePlaybackPosition } from "../videos/playback-position";

// A film's length and more. A player asks for more of the file by the same URL as it goes, so five
// minutes, which does for a song, would stop a film.
const SIGNED_FOR = 6 * 60 * 60;

// Stopped in the first minute, a video was barely started, and past 95% it is finished: either starts
// from the beginning.
const FINISHED = `("position" >= "duration" * 0.95)`;
const PART_WAY = `("position" >= 60 AND "position" < COALESCE("duration", 1e9) * 0.95)`;

const picture = (video: string) =>
  `(SELECT MIN("blob_id") FROM "active_storage_attachments" WHERE "record_type" = 'Video' AND "name" = 'thumbnail' AND "record_id" = ${video})`;

export interface VideoEntry {
  id: number;
  title: string;
  year: number | null;
  duration: number | null;
  season: number | null;
  episode: number | null;
  folder_id: number | null;
  folder_name: string | null;
  position: number;
  finished: boolean;
  watched_at: string | null;
  cover_id: number | null;
}

const BY_EPISODE = `"season_number" IS NULL, "season_number", "episode_number" IS NULL, "episode_number", "videos"."title" COLLATE NOCASE, "videos"."id"`;

// The visitor's ready videos that a condition picks, each with how far it was watched.
async function entries(db: D1Database, userId: number, condition: string, order: string, ...binds: unknown[]) {
  const { results } = await db
    .prepare(
      `SELECT "videos"."id", "videos"."title", "videos"."year", "duration", "season_number" AS "season", "episode_number" AS "episode",
         "folder_id", "folders"."name" AS "folder_name", CASE WHEN ${PART_WAY} THEN "position" ELSE 0 END AS "position",
         COALESCE(${FINISHED}, 0) AS "finished", "seen"."updated_at" AS "watched_at", ${picture(`"videos"."id"`)} AS "cover_id"
       FROM "videos" LEFT JOIN "folders" ON "folders"."id" = "videos"."folder_id"
       LEFT JOIN "video_playback_positions" AS "seen" ON "seen"."video_id" = "videos"."id" AND "seen"."user_id" = ?1
       WHERE "videos"."user_id" = ?1 AND "videos"."status" = 'ready' AND ${condition} ORDER BY ${order}`,
    )
    .bind(userId, ...binds)
    .all<Omit<VideoEntry, "finished"> & { finished: number }>();
  return results.map((entry): VideoEntry => ({ ...entry, finished: entry.finished === 1 }));
}

const byTitle = `"videos"."title" COLLATE NOCASE, "videos"."id"`;

export const continuing = (db: D1Database, userId: number) =>
  entries(db, userId, PART_WAY, `"seen"."updated_at" DESC LIMIT 12`);

// An episode is found through its show, so only what isn't one is listed on its own.
const movies = (db: D1Database, userId: number) =>
  entries(db, userId, `("video_type" IS NOT 'tv' OR "folder_id" IS NULL)`, byTitle);

// Folders with something to watch: a show when it holds episodes, else a collection of movies. One with no
// cover of its own wears its first video's picture.
export async function listFolders(db: D1Database, userId: number) {
  const { results } = await db
    .prepare(
      `WITH "ready" AS (SELECT "folder_id", "video_type", ${picture(`"videos"."id"`)} AS "cover_id",
           ROW_NUMBER() OVER (PARTITION BY "folder_id" ORDER BY ${BY_EPISODE}) AS "nth"
         FROM "videos" WHERE "user_id" = ?1 AND "status" = 'ready')
       SELECT "folders"."id", "folders"."name", CASE WHEN SUM("video_type" IS 'tv') > 0 THEN 'show' ELSE 'collection' END AS "kind",
         COUNT(*) AS "videos_count", COALESCE((SELECT MIN("blob_id") FROM "active_storage_attachments" WHERE "record_type" = 'Folder'
           AND "name" = 'cover_image' AND "record_id" = "folders"."id"), MAX(CASE WHEN "nth" = 1 THEN "cover_id" END)) AS "cover_id"
       FROM "folders" INNER JOIN "ready" ON "ready"."folder_id" = "folders"."id"
       WHERE "folders"."user_id" = ?1 GROUP BY "folders"."id" ORDER BY "folders"."name" COLLATE NOCASE, "folders"."id"`,
    )
    .bind(userId)
    .all<{ id: number; name: string; kind: "show" | "collection"; videos_count: number; cover_id: number | null }>();
  return results;
}

interface Detail {
  id: number;
  folder_id: number | null;
  added_at: string;
  finished: number;
}

// What the videos page filters and sorts by, beyond what every list of videos says.
async function details(db: D1Database, userId: number) {
  const [videos, genres] = await Promise.all([
    db
      .prepare(
        `SELECT "videos"."id", "folder_id", "videos"."created_at" AS "added_at", COALESCE(${FINISHED}, 0) AS "finished"
         FROM "videos" LEFT JOIN "video_playback_positions" AS "seen" ON "seen"."video_id" = "videos"."id" AND "seen"."user_id" = ?1
         WHERE "videos"."user_id" = ?1 AND "videos"."status" = 'ready'`,
      )
      .bind(userId)
      .all<Detail>(),
    db
      .prepare(
        `SELECT "videos"."id", "tags"."name" FROM "videos"
         INNER JOIN "taggings" ON "taggable_type" = 'Video' AND "taggable_id" = "videos"."id"
         INNER JOIN "tags" ON "tags"."id" = "tag_id" AND "tag_type" = 'genre'
         WHERE "videos"."user_id" = ? AND "videos"."status" = 'ready' ORDER BY "tags"."name"`,
      )
      .bind(userId)
      .all<{ id: number; name: string }>(),
  ]);
  const named = Map.groupBy(genres.results, ({ id }) => id);
  return videos.results.map((video) => ({ ...video, genres: (named.get(video.id) ?? []).map(({ name }) => name) }));
}

export async function listVideos(db: D1Database, userId: number) {
  const [partWay, folders, all, more] = await Promise.all([
    continuing(db, userId),
    listFolders(db, userId),
    movies(db, userId),
    details(db, userId),
  ]);
  const byId = new Map(more.map((video) => [video.id, video]));
  const byFolder = Map.groupBy(more, ({ folder_id }) => folder_id);
  return {
    continuing: partWay,
    folders: folders.map((folder) => {
      const held = byFolder.get(folder.id) ?? [];
      return {
        ...folder,
        genres: [...new Set(held.flatMap(({ genres }) => genres))].sort(),
        finished_count: held.filter(({ finished }) => finished === 1).length,
      };
    }),
    movies: all.map((movie) => ({
      ...movie,
      added_at: byId.get(movie.id)?.added_at ?? null,
      genres: byId.get(movie.id)?.genres ?? [],
    })),
  };
}

export const everyVideo = (db: D1Database, userId: number) => entries(db, userId, "TRUE", byTitle);

// A show or a collection with its videos in order, or null when the visitor has none by that id.
export async function findShow(db: D1Database, userId: number, id: number) {
  const folder = await db
    .prepare(`SELECT "id", "name" FROM "folders" WHERE "id" = ? AND "user_id" = ?`)
    .bind(id, userId)
    .first<{ id: number; name: string }>();
  return folder && { ...folder, videos: await entries(db, userId, `"folder_id" = ?2`, BY_EPISODE, id) };
}

const findEntry = async (db: D1Database, userId: number, id: number) =>
  (await entries(db, userId, `"videos"."id" = ?2`, `"videos"."id"`, id))[0] ?? null;

// A video as its player takes it. Only an episode leads to another: a film's collection isn't a sequence.
export async function findVideo(db: D1Database, userId: number, id: number) {
  const video = await findEntry(db, userId, id);
  if (!video) return null;
  const { folder_id: folderId, folder_name: name, ...entry } = video;
  const [subtitles, episodes] = await Promise.all([
    db
      .prepare(`SELECT "id", "label", "language" FROM "video_subtitles" WHERE "video_id" = ? ORDER BY "label"`)
      .bind(id)
      .all<{ id: number; label: string; language: string | null }>(),
    folderId === null ? [] : entries(db, userId, `"folder_id" = ?2 AND "video_type" = 'tv'`, BY_EPISODE, folderId),
  ]);
  const at = episodes.findIndex((episode) => episode.id === id);
  return {
    ...entry,
    folder: folderId === null ? null : { id: folderId, name },
    subtitles: subtitles.results,
    next: (at >= 0 && episodes[at + 1]) || null,
  };
}

// The video's file, by a redirect to a signed link, or null when there is none.
export async function videoFileUrl(env: Env, origin: string, userId: number, id: number): Promise<string | null> {
  const file = (await findEntry(env.DB, userId, id)) && (await attachedBlob(env.DB, "Video", id, "file"));
  return file ? fileUrl(env, origin, file, { expiresIn: SIGNED_FOR }) : null;
}

export const subtitleText = (db: D1Database, userId: number, videoId: number, id: number) =>
  db
    .prepare(
      `SELECT "vtt" FROM "video_subtitles" INNER JOIN "videos" ON "videos"."id" = "video_id"
       WHERE "video_subtitles"."id" = ? AND "video_id" = ? AND "videos"."user_id" = ?`,
    )
    .bind(id, videoId, userId)
    .first<string>("vtt");

// Saves where a video of the visitor's is. False when they have none by that id.
export async function savePosition(db: D1Database, userId: number, id: number, position: number): Promise<boolean> {
  if (!(await findEntry(db, userId, id))) return false;
  await storePlaybackPosition(db, userId, id, position);
  return true;
}
