import { bucketClient, objectUrl } from "./bucket";
import { RailsCrash } from "../rest/rails-params";
import { contentType } from "./marcel";

// A blob as attach finds it: a direct upload's comes with no metadata, so nothing has named its type.
export interface AttachingBlob {
  id: number;
  key: string;
  filename: string;
  content_type: string | null;
  byte_size: number;
  metadata: string | null;
}

// ActiveStorage::Blob.find: the blob, or a RailsCrash 404.
export async function findAttachingBlob(db: D1Database, id: number): Promise<AttachingBlob> {
  const blob = await db
    .prepare(
      `SELECT "id", "key", "filename", "content_type", "byte_size", "metadata" FROM "active_storage_blobs" WHERE "id" = ?`,
    )
    .bind(id)
    .first<AttachingBlob>();
  if (!blob) throw new RailsCrash("Couldn't find ActiveStorage::Blob", 404);
  return blob;
}

// What made attach fail, which the controllers answer as "Upload failed: <message>" (503).
export class AttachFailed extends Error {}

const CHUNK = 4 * 1024;

// Blob#identify_without_saving, which attach runs: unless the blob is identified, its type is what
// Marcel names from the first 4 KB of its file, its name and its declared type. Answers the UPDATE that
// saves it with the record, or nothing when there is nothing to save. A file storage doesn't have is
// ActiveStorage::FileNotFoundError.
export async function identifying(env: Env, db: D1Database, blob: AttachingBlob) {
  const metadata = JSON.parse(blob.metadata ?? "{}") as Record<string, unknown>;
  if (metadata.identified) return null;
  const bytes = blob.byte_size > 0 ? await firstChunk(env, blob.key) : new Uint8Array();
  const type = contentType({ bytes, name: blob.filename, declared: blob.content_type });
  return db
    .prepare(`UPDATE "active_storage_blobs" SET "content_type" = ?, "metadata" = ? WHERE "id" = ?`)
    .bind(type, JSON.stringify({ ...metadata, identified: true }), blob.id);
}

async function firstChunk(env: Env, key: string): Promise<Uint8Array> {
  const response = await bucketClient(env).fetch(objectUrl(env, key), { headers: { range: `bytes=0-${CHUNK - 1}` } });
  if (response.status === 404) throw new AttachFailed("ActiveStorage::FileNotFoundError");
  if (!response.ok) throw new AttachFailed(/<Message>([^<]*)<\/Message>/.exec(await response.text())?.[1] ?? "");
  return new Uint8Array(await response.arrayBuffer());
}
