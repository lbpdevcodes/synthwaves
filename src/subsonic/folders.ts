import { literal } from "../db/literal";
import { iso8601 } from "../lib/rails-time";
import { compact, integerForWhere, presence } from "../lib/ruby";
import { SubsonicError, ok } from "./envelope";
import type { Request } from "./methods";
import { type VideoRow, videoEntries } from "./videos";
import type { XmlHash } from "./xml";

export type FolderRow = {
  id: number;
  name: string;
  description: string | null;
  parent_id: number | null;
  created_at: string;
};

// folders_controller.rb#get_folders: every folder by name, as one flat list; nested ones carry parentId.
export async function getFolders({ db, user }: Request): Promise<XmlHash> {
  const counts = await db
    .prepare(
      `SELECT COUNT(*) AS "count_all", "videos"."folder_id" AS "videos_folder_id" FROM "videos"
       WHERE "videos"."user_id" = ${literal(user.id)} AND "videos"."status" = 'ready' GROUP BY "videos"."folder_id"`,
    )
    .raw<[number, number | null]>();
  const videoCounts = new Map(counts.map(([count, folderId]) => [folderId, count]));
  const folders = await db
    .prepare(
      `SELECT "folders".* FROM "folders" WHERE "folders"."user_id" = ${literal(user.id)} ORDER BY "folders"."name" ASC`,
    )
    .all<FolderRow>();
  return ok({ folders: { folder: folders.results.map((f) => folderEntry(f, videoCounts.get(f.id) ?? 0)) } });
}

// folders_controller.rb#get_folder: the folder with its ready videos by season and episode (to_detail).
export async function getFolder({ db, user, params }: Request): Promise<XmlHash> {
  const folder = await db
    .prepare(
      `SELECT "folders".* FROM "folders" WHERE "folders"."user_id" = ${literal(user.id)}
       AND "folders"."id" = ${literal(integerForWhere(params.get("id") ?? ""))} LIMIT 1`,
    )
    .first<FolderRow>();
  if (!folder) throw new SubsonicError(70, "Folder not found");
  return folderAnswer(db, folder);
}

// Subsonic::FolderSerializer.to_detail, in the envelope: the folder with its ready videos.
export async function folderAnswer(db: D1Database, folder: FolderRow): Promise<XmlHash> {
  const videos = await db
    .prepare(
      `SELECT "videos".* FROM "videos" WHERE "videos"."folder_id" = ${literal(folder.id)} AND "videos"."status" = 'ready'
       ORDER BY "videos"."season_number" ASC, "videos"."episode_number" ASC`,
    )
    .all<VideoRow>();
  const video = await videoEntries(db, videos.results);
  return ok({ folder: { ...folderEntry(folder, videos.results.length), video } });
}

// Subsonic::FolderSerializer.to_entry.
function folderEntry(folder: FolderRow, videoCount: number): XmlHash {
  return compact({
    id: String(folder.id),
    name: folder.name,
    description: presence(folder.description),
    parentId: folder.parent_id === null ? null : String(folder.parent_id),
    videoCount,
    created: iso8601(folder.created_at),
  });
}
