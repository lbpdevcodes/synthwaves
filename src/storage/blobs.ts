import { contentDisposition } from "./content-disposition";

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

// How Rails' blob redirect has a file served: inline only for a type a browser may show in place, unless
// the URL asks for an attachment, and never as a type a browser would run.
export function servedAs(blob: StoredBlob, disposition?: string): { type: string; disposition: string } {
  const runs = blob.content_type === null || SERVE_AS_BINARY.has(blob.content_type);
  const inline = !runs && ALLOWED_INLINE.has(blob.content_type!) && disposition !== "attachment";
  return {
    type: runs ? "application/octet-stream" : blob.content_type!,
    disposition: contentDisposition(inline ? "inline" : "attachment", blob.filename),
  };
}
