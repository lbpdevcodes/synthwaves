import { idLiterals } from "../db/id-list";
import { literal } from "../db/literal";

export interface AttachedBlob {
  id: number;
  key: string;
  filename: string;
  content_type: string | null;
  byte_size: number;
}

// record.<name> for one has_one_attached record, by Rails' statement: the first attachment, with no order.
export const attachedBlob = (db: D1Database, recordType: string, recordId: number, name: string) =>
  db
    .prepare(
      `SELECT "active_storage_blobs"."id", "active_storage_blobs"."key", "active_storage_blobs"."filename",
              "active_storage_blobs"."content_type", "active_storage_blobs"."byte_size"
       FROM "active_storage_blobs" WHERE "active_storage_blobs"."id" = (SELECT "active_storage_attachments"."blob_id"
         FROM "active_storage_attachments" WHERE "active_storage_attachments"."record_id" = ${literal(recordId)}
         AND "active_storage_attachments"."record_type" = ${literal(recordType)}
         AND "active_storage_attachments"."name" = ${literal(name)} LIMIT 1)`,
    )
    .first<AttachedBlob>();

// includes(<name>_attachment: :blob) for has_one_attached: each record's blob, the first attachment
// as the preload reads them when a record has two.
export async function attachedBlobs(db: D1Database, recordType: string, name: string, recordIds: number[]) {
  const { results } = await db
    .prepare(
      `SELECT "active_storage_attachments"."record_id", "active_storage_blobs"."id", "active_storage_blobs"."key",
              "active_storage_blobs"."filename", "active_storage_blobs"."content_type",
              "active_storage_blobs"."byte_size"
       FROM "active_storage_attachments" INNER JOIN "active_storage_blobs"
         ON "active_storage_blobs"."id" = "active_storage_attachments"."blob_id"
       WHERE "active_storage_attachments"."record_type" = '${recordType}'
         AND "active_storage_attachments"."name" = '${name}'
         AND "active_storage_attachments"."record_id" IN (${idLiterals(recordIds)})`,
    )
    .all<AttachedBlob & { record_id: number }>();
  const blobs = new Map<number, AttachedBlob>();
  for (const { record_id, ...blob } of results) if (!blobs.has(record_id)) blobs.set(record_id, blob);
  return blobs;
}
