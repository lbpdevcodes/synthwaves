-- The Worker's own table: what the Mac worker (scripts/process) still has to do for a record, which
-- Rails does in the request (an upload's tags) or in its conversion queue (AudioConversionJob,
-- LoudnessAnalysisJob, VideoConversionJob). Written in the same batch as the record or its attachment.
CREATE TABLE "pending_work" (
  "id" integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  "kind" varchar NOT NULL,
  "record_type" varchar NOT NULL,
  "record_id" integer NOT NULL,
  "details" text,
  "attempts" integer NOT NULL DEFAULT 0,
  "last_error" text,
  "created_at" datetime(6) NOT NULL,
  "updated_at" datetime(6) NOT NULL
);
CREATE INDEX "index_pending_work_on_record" ON "pending_work" ("record_type", "record_id");
