# Production data

- **Storage:** the Worker stores into an R2 bucket through its S3 API. Every object sits
  at the bucket's root, named by its `active_storage_blobs.key`. The bucket has no public
  address, so only the Worker's presigned URLs reach a file.
- R2 refuses a multipart upload whose parts, the last aside, differ in size
  (`InvalidPart`). `partSizeFor` always gives equal parts.
- **Importing a snapshot of the Rails database:**
  1. Decrypt the one Rails-encrypted column from the Rails checkout:
     `cd ../synthwaves && bundle exec ruby ../synthwaves-api/scripts/decrypt-rails-fields.rb <snapshot> <keys.json>`
  2. Load it: `node scripts/import-production.ts --snapshot <snapshot> --field-keys <keys.json> [--remote --database <name>]`.
     It replaces the target's rows, rebuilds `tracks_search`, and fails unless
     every table's count matches the snapshot with no foreign key violations.
  3. Delete `keys.json`, which holds the plaintext.
- **Field encryption:** `users.youtube_api_key` is stored as AES-GCM under the
  `FIELD_ENCRYPTION_KEY` secret (`src/crypto/field-encryption.ts`). For local
  use, put it in `.dev.vars` (see `.dev.vars.example`).
- **Backups:** `wrangler d1 export` refuses a database with an FTS5 table, so
  the 3am cron writes the rows as SQL itself (`src/backup/`), and deletes the
  copy from a week before. To restore, make an empty D1 database and apply the migrations. Then
  gunzip the file and run `wrangler d1 execute DB --file`. D1 Time Travel covers
  the last 30 days besides. `src/backup/tables.ts` holds the load order, which
  the backup and `scripts/import-production.ts` share. It has no imports,
  because Node loads it.
- **D1 SQL limits:**
  - A statement is capped at 100 KB. `insertStatements` batches rows under 90 KB
    and appends any longer text in chunks.
  - A compound SELECT allows only a few terms. Use scalar subqueries, not long
    `UNION ALL` chains.
