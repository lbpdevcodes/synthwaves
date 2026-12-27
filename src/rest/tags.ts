import type { Context } from "hono";
import { literal } from "../db/literal";
import type { SignedIn } from "./authentication";
import { allParams } from "./request-params";
import { json } from "./respond";
import { tagView, type TagRow } from "./serializers";

// TagsController#index: every tag, whoever tagged with it, by name and unpaged. type picks the kind,
// and q how the name starts.
export async function listTags(c: Context<SignedIn>): Promise<Response> {
  const params = await allParams(c);
  const where: string[] = [];
  const type = params.get("type");
  if (type?.trim()) where.push(`"tags"."tag_type" = ${literal(type)}`);
  const q = params.get("q");
  if (q?.trim()) where.push(`(name LIKE ${literal(`${q}%`)})`);

  const { results } = await c.env.DB.prepare(
    `SELECT "tags".* FROM "tags" ${where.length ? `WHERE ${where.join(" AND ")} ` : ""}ORDER BY "tags"."name" ASC`,
  ).all<TagRow>();
  return json({ tags: results.map(tagView) });
}
