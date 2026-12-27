# The database

**The database is D1:**

- `migrations/` copies each table's DDL from `../synthwaves/db/structure.sql`
  (not `schema.rb`, which is stale), with the same table and column names, so
  production rows import as they are.
- `src/db/schema.ts` declares the same tables for Drizzle.
- Dropped features' tables are left out: `flipper_*`, `ahoy_*`,
  `maintenance_tasks_runs` and `downloads`.
- The Worker's own tables, which Rails doesn't have: `rate_limits` (0003),
  `api_key_checks` (0004), `blob_purges` (0005), `pending_work` (0006), and the
  ephemeral `enrichment_claims` and `enrichment_runs` (0007).
- `npm run types` regenerates `worker-configuration.d.ts` with
  `--strict-vars=false`, so a var such as `PURGE_BLOBS` is a string, not the
  one value `wrangler.jsonc` gives it. The secrets' names come from `.dev.vars.example`.
- **D1 binds at most 100 parameters** per statement, and local D1 enforces it.
  Lists of ids go into the SQL as integer literals (`src/db/id-list.ts`).
- **Statements copied from Rails carry literal values** (`src/db/literal.ts`),
  as Rails sends them, never `?` binds. SQLite plans a bound LIKE pattern
  differently from a literal one, and with no ORDER BY the plan decides the
  order (SYN-130: search3's albums came back in another order with binds).
- **An ORDER BY with ties names its tiebreak** when Rails' plan decides one, as
  All Tracks (title, then id) and Podcasts (newest, then id) do. SQLite's sort
  keeps ties in the order the plan read them.
