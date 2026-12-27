import type { Context } from "hono";
import { literal } from "../db/literal";
import { attachedBlobs } from "../storage/attachments";
import { blobRedirectUrl } from "../storage/blob-redirect";
import type { SignedIn } from "./authentication";
import { idParam, type ParamValue } from "./rails-params";

// current_user.<table>.find(id), params[:id] unless given: the id cast as Active Model casts it, so
// "12abc" is 12 and "abc" or none finds nothing.
export const findOwned = <Row>(c: Context<SignedIn>, table: string, id: ParamValue = c.req.param("id") ?? "") =>
  c.env.DB.prepare(
    `SELECT "${table}".* FROM "${table}" WHERE "${table}"."user_id" = ${literal(c.get("user").id)} AND "${table}"."id" = ${literal(idParam(id))} LIMIT 1`,
  ).first<Row>();

// cover_image_url for many albums: url_for each album's cover, by album id.
export async function coverUrls(c: Context<SignedIn>, albumIds: number[]): Promise<Map<number, string>> {
  const covers = await attachedBlobs(c.env.DB, "Album", "cover_image", albumIds);
  const origin = new URL(c.req.url).origin;
  const urls = await Promise.all(
    [...covers].map(async ([id, blob]) => [id, await blobRedirectUrl(origin, c.env, blob)] as const),
  );
  return new Map(urls);
}
