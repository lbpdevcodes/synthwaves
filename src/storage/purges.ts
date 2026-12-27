import { railsTimestamp } from "../lib/rails-time";
import { deleteObject } from "./bucket";
import { purgeBlob } from "./uploads";

// Records each blob of the attachments `attachmentIds` (a subselect) names, before they go: Rails'
// purge_later. Put it in the same batch, ahead of the statement that deletes the attachments.
export const recordOrphans = (db: D1Database, attachmentIds: string): D1PreparedStatement =>
  db
    .prepare(
      `INSERT OR IGNORE INTO "blob_purges" ("blob_id", "key", "created_at")
       SELECT "b"."id", "b"."key", ? FROM "active_storage_attachments" "a"
       INNER JOIN "active_storage_blobs" "b" ON "b"."id" = "a"."blob_id" WHERE "a"."id" IN (${attachmentIds})`,
    )
    .bind(railsTimestamp(new Date()));

// Records per sweep: up to three D1 queries and a bucket request each, well under an invocation's limits.
const SWEEP = 200;

// ActiveStorage::PurgeJob, for what the writes recorded, and only with PURGE_BLOBS on. A blob an
// attachment uses again is kept. Otherwise its row goes (Blob#purge, unless a purge already took it) and
// then its object. The record goes either way.
export async function purgeRecordedBlobs(env: Env): Promise<void> {
  if (env.PURGE_BLOBS !== "on") return;
  const db = env.DB;
  const { results } = await db
    .prepare(
      `SELECT "p"."blob_id", "p"."key", "b"."id" IS NOT NULL AS "stored" FROM "blob_purges" "p"
       LEFT JOIN "active_storage_blobs" "b" ON "b"."id" = "p"."blob_id" ORDER BY "p"."blob_id" LIMIT ${SWEEP}`,
    )
    .all<{ blob_id: number; key: string; stored: number }>();
  for (const record of results) {
    if (!record.stored || (await purgeBlob(db, record.blob_id))) await deleteObject(env, record.key);
    await db.prepare(`DELETE FROM "blob_purges" WHERE "blob_id" = ?`).bind(record.blob_id).run();
  }
}
