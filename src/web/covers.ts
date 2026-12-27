import { bucketClient, objectUrl } from "../storage/bucket";
import { isInlineImage } from "../storage/blobs";

// A picture itself, not a redirect to a signed URL: that URL is new each time, so a browser would fetch
// every cover again on every visit. A blob's bytes never change, so the browser keeps it for a year.
const KEEP = "private, max-age=31536000, immutable";

const OWNERS = Object.entries({ Album: "albums", Video: "videos", Folder: "folders" });

// The picture blob by that id, attached to one of the visitor's albums, videos or folders.
export async function coverResponse(env: Env, userId: number, blobId: number): Promise<Response> {
  const blob = await env.DB.prepare(
    `SELECT "key", "content_type" FROM "active_storage_blobs" WHERE "id" = ?1 AND EXISTS (
       SELECT 1 FROM "active_storage_attachments" WHERE "blob_id" = ?1 AND "name" IN ('cover_image', 'thumbnail') AND (${OWNERS.map(
         ([type, table]) =>
           `("record_type" = '${type}' AND "record_id" IN (SELECT "id" FROM "${table}" WHERE "user_id" = ?2))`,
       ).join(" OR ")}))`,
  )
    .bind(blobId, userId)
    .first<{ key: string; content_type: string | null }>();
  if (!blob || !isInlineImage(blob.content_type)) return new Response(null, { status: 404 });

  const stored = await bucketClient(env).fetch(objectUrl(env, blob.key));
  if (!stored.ok) {
    await stored.body?.cancel();
    return new Response(null, { status: 502, headers: { "cache-control": "no-store" } });
  }
  return new Response(stored.body, {
    headers: { "content-type": blob.content_type!, "cache-control": KEEP, "x-content-type-options": "nosniff" },
  });
}
