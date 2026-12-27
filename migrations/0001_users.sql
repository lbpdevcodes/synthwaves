-- Copied from synthwaves' db/structure.sql so production rows import as they are.
CREATE TABLE "users" (
  "id" integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  "email_address" varchar NOT NULL,
  "password_digest" varchar NOT NULL,
  "created_at" datetime(6) NOT NULL,
  "updated_at" datetime(6) NOT NULL,
  "admin" boolean DEFAULT FALSE NOT NULL,
  "name" varchar,
  "subsonic_password" varchar,
  "theme" varchar DEFAULT 'synthwave' NOT NULL,
  "youtube_api_key" varchar
);
CREATE UNIQUE INDEX "index_users_on_email_address" ON "users" ("email_address");
