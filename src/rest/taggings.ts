import type { Context } from "hono";
import { literal } from "../db/literal";
import { blank, downcase, strip } from "../lib/ruby";
import { railsTimestamp } from "../lib/rails-time";
import { castText } from "./active-model";
import type { SignedIn } from "./authentication";
import { paramToS, railsParams, scalarParam } from "./rails-params";
import { findOwned } from "./records";
import { json } from "./respond";
import { tagView, type TagRow } from "./serializers";

const TAGGABLE_TABLES = new Map([
  ["Track", "tracks"],
  ["Album", "albums"],
  ["Artist", "artists"],
]);
const TAG_TYPES = ["genre", "mood"];

// TaggingsController#create: the user's track, album or artist, tagged once with the tag of that name
// and type, found or created. Always 201.
export async function createTagging(c: Context<SignedIn>): Promise<Response> {
  const params = await railsParams(c);
  const type = typeof params.taggable_type === "string" ? params.taggable_type : "";
  const table = TAGGABLE_TABLES.get(type);
  if (!table) return json({ error: `taggable_type must be one of: ${[...TAGGABLE_TABLES.keys()].join(", ")}` }, 422);
  const taggable = await findOwned<{ id: number }>(c, table, params.taggable_id ?? null);
  if (!taggable) return json({ error: "Not found" }, 404);

  const now = railsTimestamp(new Date());
  const name = downcase(strip(paramToS(params.name)));
  const tag = await findOrCreateTag(c.env.DB, name, castText(scalarParam(params.tag_type)), now);
  if ("errors" in tag) return json({ error: `Validation failed: ${tag.errors.join(", ")}` }, 422);
  const tagging = await findOrCreateTagging(c, tag.id, type, taggable.id, now);
  return json({ id: tagging, tag: tagView(tag), taggable_type: type, taggable_id: taggable.id }, 201);
}

// Tag.find_or_create_by!(name:, tag_type:). Its validations, in Rails' order: name present, name unique
// for the type (which the find has already settled), tag_type present and genre or mood.
async function findOrCreateTag(db: D1Database, name: string, tagType: string | null, now: string) {
  const type = tagType === null ? "IS NULL" : `= ${literal(tagType)}`;
  const found = await db
    .prepare(`SELECT "tags".* FROM "tags" WHERE "tags"."name" = ${literal(name)} AND "tags"."tag_type" ${type} LIMIT 1`)
    .first<TagRow>();
  if (found) return found;

  const errors = [];
  if (blank(name)) errors.push("Name can't be blank");
  if (tagType === null || blank(tagType)) errors.push("Tag type can't be blank");
  if (tagType === null || !TAG_TYPES.includes(tagType)) errors.push("Tag type is not included in the list");
  if (errors.length) return { errors };
  return (await db
    .prepare(`INSERT INTO "tags" ("name", "tag_type", "created_at", "updated_at") VALUES (?, ?, ?, ?) RETURNING *`)
    .bind(name, tagType, now, now)
    .first<TagRow>())!;
}

// current_user.taggings.find_or_create_by!(tag:, taggable:): its id.
async function findOrCreateTagging(c: Context<SignedIn>, tagId: number, type: string, taggableId: number, now: string) {
  const db = c.env.DB;
  const user = c.get("user").id;
  const found = await db
    .prepare(
      `SELECT "taggings"."id" FROM "taggings" WHERE "taggings"."user_id" = ${literal(user)} AND "taggings"."tag_id" = ${literal(tagId)} AND "taggings"."taggable_type" = ${literal(type)} AND "taggings"."taggable_id" = ${literal(taggableId)} LIMIT 1`,
    )
    .first<number>("id");
  if (found !== null) return found;
  return (await db
    .prepare(
      `INSERT INTO "taggings" ("tag_id", "taggable_type", "taggable_id", "user_id", "created_at", "updated_at") VALUES (?, ?, ?, ?, ?, ?) RETURNING "id"`,
    )
    .bind(tagId, type, taggableId, user, now, now)
    .first<number>("id"))!;
}

// TaggingsController#destroy: the user's tagging goes; the tag stays.
export async function destroyTagging(c: Context<SignedIn>): Promise<Response> {
  await railsParams(c);
  const tagging = await findOwned<{ id: number }>(c, "taggings");
  if (!tagging) return json({ error: "Not found" }, 404);
  await c.env.DB.prepare(`DELETE FROM "taggings" WHERE "taggings"."id" = ?`).bind(tagging.id).run();
  return new Response(null, { status: 204 });
}
