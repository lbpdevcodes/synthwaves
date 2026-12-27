-- The Worker's own table, not in Rails, which counts these in its cache store.
-- A rate-limited request's count in its window; expires_at is epoch seconds.
CREATE TABLE "rate_limits" ("key" varchar PRIMARY KEY NOT NULL, "count" integer NOT NULL, "expires_at" integer NOT NULL);
