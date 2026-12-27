import { literal } from "../db/literal";
import { toI } from "../lib/ruby";
import { attachedBlob } from "../storage/attachments";
import type { StoredBlob } from "../storage/blobs";
import { fileUrl } from "../storage/files";
import { notFound, redirect } from "../storage/responses";
import { SubsonicError } from "./envelope";
import type { Request } from "./methods";

// media_controller.rb, video_controller.rb#stream and #get_thumbnail, and folders_controller.rb
// #get_folder_cover. Each answers with a redirect straight to the file's signed link, where Rails
// redirects to its own blob URL, which redirects there. Images come at their own size, whatever size
// asks: a Worker can't resize them.

// stream and download: any of the user's tracks that has audio.
export async function stream({ db, env, origin, user, params }: Request): Promise<Response> {
  const track = await owned(db, "tracks", user.id, toI(params.get("id")));
  const audio = track && (await attachedBlob(db, "Track", track, "audio_file"));
  if (!audio) throw new SubsonicError(70, "Song not found");
  return redirect(await fileUrl(env, origin, audio));
}

// getCoverArt: the album's cover. The id is "<album id>-<updated at>", and to_i reads the album id.
export async function getCoverArt({ db, env, origin, user, params }: Request): Promise<Response> {
  const album = await owned(db, "albums", user.id, toI(params.get("id")));
  const cover = album && (await attachedBlob(db, "Album", album, "cover_image"));
  return cover ? redirect(await fileUrl(env, origin, cover)) : notFound();
}

// videoStream: a ready video's file.
export async function videoStream({ db, env, origin, user, params }: Request): Promise<Response> {
  const video = await owned(db, "videos", user.id, toI(params.get("id")), `AND "videos"."status" = 'ready'`);
  const file = video && (await attachedBlob(db, "Video", video, "file"));
  if (!file) throw new SubsonicError(70, "Video not found");
  return redirect(await fileUrl(env, origin, file));
}

// getVideoThumbnail: any of the user's videos' thumbnail.
export async function getVideoThumbnail({ db, env, origin, user, params }: Request): Promise<Response> {
  const video = await owned(db, "videos", user.id, toI(params.get("id")));
  const thumbnail = video && (await attachedBlob(db, "Video", video, "thumbnail"));
  return thumbnail ? redirect(await fileUrl(env, origin, thumbnail)) : notFound();
}

// getFolderCover: Folder#cover.
export async function getFolderCover({ db, env, origin, user, params }: Request): Promise<Response> {
  const folder = await owned(db, "folders", user.id, toI(params.get("id")));
  const cover = folder && (await folderCover(db, folder));
  return cover ? redirect(await fileUrl(env, origin, cover)) : notFound();
}

// Its own cover, else its first ready episode's thumbnail by season and episode, else the first cover
// among its subfolders by name, looked for at every depth.
async function folderCover(db: D1Database, folderId: number): Promise<StoredBlob | null> {
  const own = await attachedBlob(db, "Folder", folderId, "cover_image");
  if (own) return own;
  const episode = await db
    .prepare(
      `SELECT "videos"."id" FROM "videos" INNER JOIN "active_storage_attachments"
         ON "active_storage_attachments"."record_type" = 'Video' AND "active_storage_attachments"."name" = 'thumbnail'
         AND "active_storage_attachments"."record_id" = "videos"."id"
       WHERE "videos"."folder_id" = ${literal(folderId)} AND "videos"."status" = 'ready'
       ORDER BY "videos"."season_number" ASC, "videos"."episode_number" ASC LIMIT 1`,
    )
    .first<{ id: number }>();
  if (episode) return attachedBlob(db, "Video", episode.id, "thumbnail");
  const children = await db
    .prepare(
      `SELECT "folders"."id" FROM "folders" WHERE "folders"."parent_id" = ${literal(folderId)} ORDER BY "folders"."name" ASC`,
    )
    .raw<[number]>();
  for (const [child] of children) {
    const cover = await folderCover(db, child);
    if (cover) return cover;
  }
  return null;
}

// The id of the user's record, or null: current_user.<table>.find(id).
async function owned(db: D1Database, table: string, userId: number, id: number, filter = ""): Promise<number | null> {
  const row = await db
    .prepare(
      `SELECT "${table}"."id" FROM "${table}" WHERE "${table}"."user_id" = ${literal(userId)} AND "${table}"."id" = ${literal(id)} ${filter} LIMIT 1`,
    )
    .first<{ id: number }>();
  return row?.id ?? null;
}
