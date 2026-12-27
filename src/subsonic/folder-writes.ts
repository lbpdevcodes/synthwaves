// folders_controller.rb's writes. A missing parameter is error 10, a folder or video the user doesn't have
// 70 ("Folder not found", "Video not found"), and a failed validation 0 with its messages. Each write is
// one batch, so a refusal anywhere changes nothing, as Rails' transaction does.
import { literal } from "../db/literal";
import type { User } from "../db/schema";
import { railsTimestamp } from "../lib/rails-time";
import { blank, integerForWhere, toSentence } from "../lib/ruby";
import { ok, SubsonicError } from "./envelope";
import { folderAnswer, type FolderRow } from "./folders";
import type { Request } from "./methods";
import type { XmlHash } from "./xml";
import { recordOrphans } from "../storage/purges";

// A folder named name, inside parentId's folder or at the top level, holding every videoId.
export async function createFolder({ db, user, params }: Request): Promise<XmlHash> {
  const name = params.get("name");
  if (name === undefined || blank(name)) throw new SubsonicError(10, "Required parameter is missing: name");
  const parentId = params.present("parentId") === undefined ? null : (await owned(db, user, params.get("parentId"))).id;
  if (await nameTaken(db, user, name, parentId, null)) throw new SubsonicError(0, "Name has already been taken");
  const videos = await ownVideos(db, user, params.all("videoId"));
  const now = railsTimestamp(new Date());
  const made = `(SELECT max("id") FROM "folders")`;
  const [inserted] = await db.batch([
    db
      .prepare(
        `INSERT INTO "folders" ("name", "description", "user_id", "parent_id", "created_at", "updated_at") VALUES (?, ?, ?, ?, ?, ?) RETURNING *`,
      )
      .bind(name, params.get("description") ?? null, user.id, parentId, now, now),
    ...fileVideos(db, videos, made, now),
  ]);
  return folderAnswer(db, (inserted!.results as FolderRow[])[0]!);
}

// Only what the client sent changes: name, description, and parentId (empty for the top level). Then
// videoIdToAdd go in and videoIdToRemove come out, if they are in it.
export async function updateFolder({ db, user, params }: Request): Promise<XmlHash> {
  if (blank(params.get("id") ?? "")) throw new SubsonicError(10, "Required parameter is missing: id");
  const folder = await owned(db, user, params.get("id"));
  const name = params.get("name") ?? folder.name;
  const description = params.has("description") ? params.get("description")! : folder.description;
  const parentId = !params.has("parentId")
    ? folder.parent_id
    : params.present("parentId") === undefined
      ? null
      : (await owned(db, user, params.get("parentId"))).id;
  const errors = await folderErrors(db, user, folder, name, parentId);
  if (errors.length) throw new SubsonicError(0, toSentence(errors));
  const adding = await ownVideos(db, user, params.all("videoIdToAdd"));
  const removing = await ownVideos(db, user, params.all("videoIdToRemove"));

  const now = railsTimestamp(new Date());
  const changed = name !== folder.name || description !== folder.description || parentId !== folder.parent_id;
  const id = literal(folder.id);
  const statements = [
    ...(changed
      ? [
          db
            .prepare(
              `UPDATE "folders" SET "name" = ?, "description" = ?, "parent_id" = ?, "updated_at" = ? WHERE "id" = ?`,
            )
            .bind(name, description, parentId, now, folder.id),
        ]
      : []),
    ...fileVideos(db, adding, id, now),
    ...(removing.length
      ? [
          db
            .prepare(
              `UPDATE "videos" SET "folder_id" = NULL, "updated_at" = ? WHERE "id" IN (${removing.map(literal).join(", ")}) AND "folder_id" = ${id}`,
            )
            .bind(now),
        ]
      : []),
  ];
  if (statements.length) await db.batch(statements);
  return folderAnswer(db, { ...folder, name, description, parent_id: parentId });
}

// Folder::Nesting's before_destroy moves its videos and folders up one level, unless a folder inside it
// would meet one of the same name there. Its favorites and its cover's attachment go with it; the cover's
// blob is recorded for the purge sweep.
export async function deleteFolder({ db, user, params }: Request): Promise<XmlHash> {
  if (blank(params.get("id") ?? "")) throw new SubsonicError(10, "Required parameter is missing: id");
  const folder = await owned(db, user, params.get("id"));
  const parent = literal(folder.parent_id);
  const id = literal(folder.id);
  const [children, siblings, parentName] = await Promise.all([
    names(db, `"parent_id" = ${id} ORDER BY "id"`),
    names(db, `"user_id" = ${literal(user.id)} AND "parent_id" IS ${parent} AND "id" != ${id}`),
    folder.parent_id === null
      ? null
      : db.prepare(`SELECT "name" FROM "folders" WHERE "id" = ?`).bind(folder.parent_id).first<string>("name"),
  ]);
  const clash = children.find((child) => siblings.includes(child));
  if (clash !== undefined)
    throw new SubsonicError(
      0,
      `Can't delete ${folder.name}: ${parentName ?? "Videos"} already has one named ${clash}.`,
    );
  const cover = `SELECT "id" FROM "active_storage_attachments" WHERE "record_type" = 'Folder' AND "name" = 'cover_image' AND "record_id" = ${id}`;
  await db.batch([
    db.prepare(`UPDATE "folders" SET "parent_id" = ${parent} WHERE "parent_id" = ${id}`),
    db.prepare(`UPDATE "videos" SET "folder_id" = ${parent} WHERE "folder_id" = ${id}`),
    db.prepare(`DELETE FROM "favorites" WHERE "favorable_type" = 'Folder' AND "favorable_id" = ${id}`),
    recordOrphans(db, cover),
    db.prepare(`DELETE FROM "active_storage_attachments" WHERE "id" IN (${cover})`),
    db.prepare(`DELETE FROM "folders" WHERE "id" = ${id}`),
  ]);
  return ok();
}

// The folder's validations, in Rails' order: Folder::Nesting's (a parent outside its own subtree), then
// the name's presence and its uniqueness within the parent. Uniqueness is checked when either changed.
async function folderErrors(db: D1Database, user: User, folder: FolderRow, name: string, parentId: number | null) {
  const errors: string[] = [];
  if (parentId !== folder.parent_id && parentId !== null && (await subtree(db, folder.id)).includes(parentId))
    errors.push(`${name} can't go inside itself or anything inside it`);
  if (blank(name)) errors.push("Name can't be blank");
  if ((name !== folder.name || parentId !== folder.parent_id) && (await nameTaken(db, user, name, parentId, folder.id)))
    errors.push("Name has already been taken");
  return errors;
}

// The folder's id and every saved folder's below it.
async function subtree(db: D1Database, folderId: number): Promise<number[]> {
  const rows = await db
    .prepare(
      `WITH RECURSIVE "below"("id") AS (SELECT ? UNION SELECT "folders"."id" FROM "folders" JOIN "below" ON "folders"."parent_id" = "below"."id") SELECT "id" FROM "below"`,
    )
    .bind(folderId)
    .raw<[number]>();
  return rows.map(([id]) => id);
}

async function nameTaken(db: D1Database, user: User, name: string, parentId: number | null, except: number | null) {
  const found = await db
    .prepare(
      `SELECT 1 AS "one" FROM "folders" WHERE "name" = ? AND "user_id" = ? AND "parent_id" IS ? AND "id" IS NOT ? LIMIT 1`,
    )
    .bind(name, user.id, parentId, except)
    .first();
  return found !== null;
}

async function names(db: D1Database, where: string): Promise<string[]> {
  const rows = await db.prepare(`SELECT "name" FROM "folders" WHERE ${where}`).raw<[string]>();
  return rows.map(([name]) => name);
}

// current_user.folders.find.
async function owned(db: D1Database, user: User, id: string | undefined): Promise<FolderRow> {
  const folder = await db
    .prepare(`SELECT "folders".* FROM "folders" WHERE "folders"."user_id" = ? AND "folders"."id" = ? LIMIT 1`)
    .bind(user.id, integerForWhere(id ?? ""))
    .first<FolderRow>();
  if (!folder) throw new SubsonicError(70, "Folder not found");
  return folder;
}

// current_user.videos.find(ids): every id must name one of the user's videos, a repeat once.
async function ownVideos(db: D1Database, user: User, raw: string[]): Promise<number[]> {
  const wanted = [...new Set(raw)];
  if (!wanted.length) return [];
  const ids = wanted.map((value) => integerForWhere(value)).filter((id) => id !== null);
  const { results } = ids.length
    ? await db
        .prepare(`SELECT "id" FROM "videos" WHERE "user_id" = ? AND "id" IN (${ids.map(literal).join(", ")})`)
        .bind(user.id)
        .all<{ id: number }>()
    : { results: [] };
  if (results.length !== wanted.length) throw new SubsonicError(70, "Video not found");
  return results.map((video) => video.id);
}

// Folder#add_videos: each video not in the folder moves into it.
const fileVideos = (db: D1Database, videos: number[], folderSql: string, now: string) =>
  videos.length
    ? [
        db
          .prepare(
            `UPDATE "videos" SET "folder_id" = ${folderSql}, "updated_at" = ? WHERE "id" IN (${videos.map(literal).join(", ")}) AND "folder_id" IS NOT ${folderSql}`,
          )
          .bind(now),
      ]
    : [];
