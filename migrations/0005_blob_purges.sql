-- The Worker's own table: each blob a write detached, with its object's key, for the purge sweep.
-- Rails queues ActiveStorage::PurgeJob instead; staging shares production's bucket, so the sweep deletes
-- objects only when PURGE_BLOBS is on.
CREATE TABLE "blob_purges" ("blob_id" integer PRIMARY KEY NOT NULL, "key" varchar NOT NULL, "created_at" datetime(6) NOT NULL);
