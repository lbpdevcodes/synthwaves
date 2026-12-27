import { Hono, type Context } from "hono";
import { blobUrl, type StoredBlob } from "./blobs";
import { sanitized } from "./content-disposition";
import { notFound, redirect } from "./responses";

// url_for(attachment) and the route it names: a permanent URL that redirects to a five-minute bucket
// URL. Rails signs {"_rails":{"data":<blob id>,"pur":"blob_id"}} with its secret_key_base; the
// Worker signs the same message with its own SECRET_KEY_BASE (HMAC-SHA256), in base64url so the id
// stays one path segment. A URL Rails issued doesn't verify here.
const PURPOSE = "blob_id";

export async function blobRedirectUrl(origin: string, env: Env, blob: { id: number; filename: string }) {
  return `${origin}/rails/active_storage/blobs/redirect/${await signedBlobId(env, blob.id)}/${escapeSegment(sanitized(blob.filename))}`;
}

// Blob#signed_id, as the Worker signs it: what a redirect URL carries, and what a direct upload hands
// back for a track to attach.
export async function signedBlobId(env: Env, id: number): Promise<string> {
  const message = toBase64Url(JSON.stringify({ _rails: { data: id, pur: PURPOSE } }));
  return `${message}--${toHex(await crypto.subtle.sign("HMAC", await signingKey(env), encode(message)))}`;
}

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

  const location = await blobUrl(c.env, blob, { disposition: c.req.query("disposition") });
  return redirect(location, { "cache-control": "max-age=300, private" });
}

// The blob id in a signed id this Worker made, else null. The digest is hex, so the last "--" splits it.
export async function verifiedBlobId(env: Env, signedId: string): Promise<number | null> {
  const split = signedId.lastIndexOf("--");
  const [message, digest] = [signedId.slice(0, split), signedId.slice(split + 2)];
  if (split < 1 || !/^(?:[0-9a-f]{2}){32}$/.test(digest)) return null;
  if (!(await crypto.subtle.verify("HMAC", await signingKey(env), fromHex(digest), encode(message)))) return null;

  const data = (JSON.parse(fromBase64Url(message)) as { _rails?: { data?: unknown; pur?: unknown } })._rails;
  return data?.pur === PURPOSE && Number.isInteger(data.data) ? (data.data as number) : null;
}

const signingKey = (env: Env) =>
  crypto.subtle.importKey("raw", encode(env.SECRET_KEY_BASE), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);

// ActionDispatch::Journey::Router::Utils.escape_segment: unreserved, sub-delims, ":" and "@" stay.
const escapeSegment = (text: string) =>
  text.replace(/[^A-Za-z0-9\-._~!$&'()*+,;=:@]/gu, (char) =>
    [...encode(char)].map((byte) => `%${byte.toString(16).toUpperCase().padStart(2, "0")}`).join(""),
  );

const encode = (text: string) => new TextEncoder().encode(text);

const toHex = (buffer: ArrayBuffer) =>
  [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

const fromHex = (hex: string) => new Uint8Array(hex.match(/../g)!.map((pair) => parseInt(pair, 16)));

const toBase64Url = (text: string) =>
  btoa(String.fromCharCode(...encode(text)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

const fromBase64Url = (text: string) =>
  new TextDecoder().decode(
    Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0)),
  );
