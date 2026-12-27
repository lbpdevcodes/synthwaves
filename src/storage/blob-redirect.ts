import { Hono, type Context } from "hono";
import type { StoredBlob } from "./blobs";
import { sanitized } from "./content-disposition";
import { fileUrl } from "./files";
import { notFound, redirect } from "./responses";
import { readMessage, signMessage } from "./signed-message";

// url_for(attachment) and the route it names: a permanent URL that redirects to a five-minute link. Rails signs {"_rails":{"data":<blob id>,"pur":"blob_id"}} with its secret_key_base; the
// Worker signs the same message with its own SECRET_KEY_BASE (HMAC-SHA256), in base64url so the id
// stays one path segment. A URL Rails issued doesn't verify here.
const PURPOSE = "blob_id";

export async function blobRedirectUrl(origin: string, env: Env, blob: { id: number; filename: string }) {
  return `${origin}/rails/active_storage/blobs/redirect/${await signedBlobId(env, blob.id)}/${escapeSegment(sanitized(blob.filename))}`;
}

// Blob#signed_id, as the Worker signs it: what a redirect URL carries, and what a direct upload hands
// back for a track to attach.
export const signedBlobId = (env: Env, id: number) => signMessage(env, { _rails: { data: id, pur: PURPOSE } });

export const activeStorage = new Hono<{ Bindings: Env }>();

// ActiveStorage::Blobs::RedirectController#show, on its route and on the older one without "redirect".
for (const path of ["/blobs/redirect/:signedId/*", "/blobs/:signedId/*"]) activeStorage.get(path, show);

async function show(c: Context<{ Bindings: Env }>): Promise<Response> {
  const id = await verifiedBlobId(c.env, c.req.param("signedId") ?? "");
  const blob =
    id === null
      ? null
      : await c.env.DB.prepare("SELECT key, filename, content_type FROM active_storage_blobs WHERE id = ?")
          .bind(id)
          .first<StoredBlob>();
  if (!blob) return notFound();

  const location = await fileUrl(c.env, new URL(c.req.url).origin, blob, { disposition: c.req.query("disposition") });
  return redirect(location, { "cache-control": "max-age=300, private" });
}

// The blob id in a signed id this Worker made, else null.
export async function verifiedBlobId(env: Env, signedId: string): Promise<number | null> {
  const data = ((await readMessage(env, signedId)) as { _rails?: { data?: unknown; pur?: unknown } } | null)?._rails;
  return data?.pur === PURPOSE && Number.isInteger(data.data) ? (data.data as number) : null;
}

// ActionDispatch::Journey::Router::Utils.escape_segment: unreserved, sub-delims, ":" and "@" stay.
const escapeSegment = (text: string) =>
  text.replace(/[^A-Za-z0-9\-._~!$&'()*+,;=:@]/gu, (char) =>
    [...encode(char)].map((byte) => `%${byte.toString(16).toUpperCase().padStart(2, "0")}`).join(""),
  );

const encode = (text: string) => new TextEncoder().encode(text);
