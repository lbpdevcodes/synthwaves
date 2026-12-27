import { contentDisposition } from "./content-disposition";
import { bucketObjectUrl } from "./bucket";
import { presign } from "./presign";

export interface StoredBlob {
  key: string;
  filename: string;
  content_type: string | null;
}

// Active Storage's defaults (engine.rb): types a browser may show in place, and types it would run.
const ALLOWED_INLINE = new Set([
  "image/webp",
  "image/avif",
  "image/png",
  "image/gif",
  "image/jpeg",
  "image/tiff",
  "image/bmp",
  "image/vnd.adobe.photoshop",
  "image/vnd.microsoft.icon",
  "application/pdf",
]);
const SERVE_AS_BINARY = new Set([
  "text/html",
  "image/svg+xml",
  "application/postscript",
  "application/x-shockwave-flash",
  "text/xml",
  "application/xml",
  "application/xhtml+xml",
  "application/mathml+xml",
  "text/cache-manifest",
]);

// A picture a browser may show in place.
export const isInlineImage = (contentType: string | null) =>
  contentType !== null && contentType.startsWith("image/") && ALLOWED_INLINE.has(contentType);

// ActiveStorage.service_urls_expire_in.
const EXPIRES_IN = 5 * 60;

// Blob#url as Rails' blob redirect asks for it, signed for the bucket: inline unless the type must
// download or the URL asks for an attachment, with the type it is served as. The apps follow it at once, as they follow Rails' redirects.
export interface UrlOptions {
  now?: Date;
  expiresIn?: number; // seconds the URL works for
  disposition?: string; // the blob redirect's ?disposition=; only "attachment" changes anything
}

export async function blobUrl(
  env: Env,
  blob: StoredBlob,
  { now = new Date(), expiresIn = EXPIRES_IN, disposition }: UrlOptions = {},
): Promise<string> {
  const binary = blob.content_type !== null && SERVE_AS_BINARY.has(blob.content_type);
  // forced_disposition_for_serving, else what the URL asked for, else inline.
  const forced = binary || blob.content_type === null || !ALLOWED_INLINE.has(blob.content_type);
  const inline = !forced && disposition !== "attachment";
  const url = new URL(bucketObjectUrl(env, blob.key));
  url.searchParams.set(
    "response-content-disposition",
    contentDisposition(inline ? "inline" : "attachment", blob.filename),
  );
  const servedAs = binary ? "application/octet-stream" : blob.content_type;
  if (servedAs !== null) url.searchParams.set("response-content-type", servedAs);
  const signed = await presign(url, {
    accessKeyId: env.STORAGE_ACCESS_KEY_ID,
    secretAccessKey: env.STORAGE_SECRET_ACCESS_KEY,
    region: env.STORAGE_REGION,
    now,
    expiresIn,
  });
  return signed.toString();
}
