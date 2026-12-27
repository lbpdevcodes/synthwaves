-- Ephemeral execution locks for enrichment. pending_work remains the durable queue;
-- these tables are deliberately absent from backups.
CREATE TABLE "enrichment_claims" (
  "work_id" integer PRIMARY KEY REFERENCES "pending_work" ("id") ON DELETE CASCADE,
  "token" varchar NOT NULL,
  "expires_at" datetime(6) NOT NULL
);
CREATE TABLE "enrichment_runs" (
  "kind" varchar PRIMARY KEY,
  "token" varchar NOT NULL,
  "expires_at" datetime(6) NOT NULL
);
