import { createHash } from "node:crypto";
import { contentType } from "./marcel";
import { recordOrphans } from "./purges";

export interface NewBlob {
  key: string;
  filename: string;
  content_type: string;
  byte_size: number;
  checksum: string;
}

const BASE36 = "0123456789abcdefghijklmnopqrstuvwxyz";

// ActiveStorage::Blob.build_after_unfurling: a 28-character base36 key (has_secure_token), the file's
// name, the type Marcel names from its bytes, name and declared type (unfurl), its size and its MD5 in
// base64. Rails analyzes an upload from its bytes in the request
// (Attachment#analyze_blob_from_io). Its image and audio analyzers also store a picture's size and a
// sound's duration and tags there, which nothing reads, so the Worker stores only the two flags.
export function newBlob(file: File, bytes: Uint8Array, declared: string | null = file.type): NewBlob {
  const filename = uploadedFilename(file);
  return {
    key: newKey(),
    filename,
    content_type: contentType({ bytes, name: filename, declared }),
    byte_size: bytes.length,
    checksum: createHash("md5").update(bytes).digest("base64"),
  };
}

// has_secure_token's key: 28 base36 characters.
export function newKey(): string {
  const random = crypto.getRandomValues(new Uint8Array(28));
  return [...random].map((byte) => BASE36[byte % 36]).join("");
}

// The name Rack gives an uploaded file (Multipart::Parser#get_filename): its percent escapes decoded
// when every % starts one, and bytes that aren't UTF-8 replaced.
export function uploadedFilename(file: File): string {
  const name = file.name;
  if (!(name.match(/%.?.?/g) ?? []).every((escape) => ESCAPE.test(escape))) return name;
  const bytes = name
    .split(/(%[0-9a-fA-F]{2})/)
    .flatMap((part, i) => (i % 2 ? [parseInt(part.slice(1), 16)] : [...new TextEncoder().encode(part)]));
  return new TextDecoder().decode(new Uint8Array(bytes));
}

const ESCAPE = /^%[0-9a-fA-F]{2}$/;

// The blob's row and its attachment to a record, for one batch. The attachment finds the blob by key.
export function attachBlob(db: D1Database, blob: NewBlob, record: AttachedTo, now: string) {
  return [
    db
      .prepare(
        `INSERT INTO "active_storage_blobs" ("key", "filename", "content_type", "metadata", "service_name", "byte_size", "checksum", "created_at") VALUES (?, ?, ?, '{"identified":true,"analyzed":true}', 'linode', ?, ?, ?)`,
      )
      .bind(blob.key, blob.filename, blob.content_type, blob.byte_size, blob.checksum, now),
    db
      .prepare(
        `INSERT INTO "active_storage_attachments" ("name", "record_type", "record_id", "blob_id", "created_at") SELECT ?1, ?2, coalesce(?3, ${record.idSql ?? `(SELECT max("id") FROM "${TABLES[record.type]}")`}), "id", ?4 FROM "active_storage_blobs" WHERE "key" = ?5`,
      )
      .bind(record.name, record.type, record.id ?? null, now, blob.key),
  ];
}

// A record an attachment belongs to. Without an id, it is the one idSql selects, else the newest row of
// its table: one the same batch makes.
export interface AttachedTo {
  type: "Album" | "Track" | "Video";
  id?: number;
  idSql?: string;
  name: string;
}

// The attachment of a blob that already exists (attach(blob)) to the newest row of the record's table.
export const attachToNewest = (db: D1Database, blobId: number, record: AttachedTo, now: string) =>
  db
    .prepare(
      `INSERT INTO "active_storage_attachments" ("name", "record_type", "record_id", "blob_id", "created_at") VALUES (?, ?, (SELECT max("id") FROM "${TABLES[record.type]}"), ?, ?)`,
    )
    .bind(record.name, record.type, blobId, now);

const TABLES = { Album: "albums", Track: "tracks", Video: "videos" } as const;

// Blob#purge: refused, as InvalidForeignKey, while any attachment still uses the blob. Otherwise its
// variant records go, with their images' attachments (their blobs recorded for the purge sweep), then
// the blob's row. True when the row went, so its object should go too.
export async function purgeBlob(db: D1Database, blobId: number): Promise<boolean> {
  const used = await db
    .prepare(`SELECT 1 AS one FROM "active_storage_attachments" WHERE "blob_id" = ? LIMIT 1`)
    .bind(blobId)
    .first();
  if (used) return false;
  const variants = `SELECT "id" FROM "active_storage_variant_records" WHERE "blob_id" = ${Number(blobId)}`;
  const images = `SELECT "id" FROM "active_storage_attachments" WHERE "record_type" = 'ActiveStorage::VariantRecord' AND "name" = 'image' AND "record_id" IN (${variants})`;
  await db.batch([
    recordOrphans(db, images),
    db.prepare(`DELETE FROM "active_storage_attachments" WHERE "id" IN (${images})`),
    db.prepare(`DELETE FROM "active_storage_variant_records" WHERE "blob_id" = ?`).bind(blobId),
    db.prepare(`DELETE FROM "active_storage_blobs" WHERE "id" = ?`).bind(blobId),
  ]);
  return true;
}
