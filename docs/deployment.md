# Deployment

- **Nothing in the repo belongs to one account.** `wrangler.jsonc` names no domain, database id or
  bucket, so a fork deploys to its owner's account and takes updates without conflicts.
- **`npm run deploy`** (`scripts/deploy/`) migrates the database, then deploys. A new site is deployed
  first, which makes its database and buckets, and then migrated. Later deploys keep them. The script
  reads the database's id from the Worker as deployed, since Wrangler can't migrate without one, and
  stops if it can't tell whether the site exists.
- **Secrets a site can't run without** are made by the script the first time they are missing
  (`scripts/deploy/secrets.ts`), and never replaced. A site that has never run also gets a
  `SETUP_CODE`, printed at the end of the log. Its owner gives it at `/setup` to make the library's one
  account, and setup then closes for good. A lost code can be replaced: set `SETUP_CODE` in the dashboard.
- **What a site sets in its own dashboard,** which deploys leave alone:
  - its domain, under the Worker's Settings, Domains & Routes;
  - `LANDING_PAGE`, as `on`, to greet visitors with what synthwaves is, as synthwaves.fm does;
  - any other secret listed in `.dev.vars.example`, such as Apple Music's keys. Setting one
    redeploys the live version.
- **A site from before SYN-204** named its bucket in the variable `STORAGE_BUCKET`. Its next
  `npm run deploy` binds that bucket as `MEDIA`, and later ones keep it. The `STORAGE_*` variables and
  secrets are unused after that.
- **On Cloudflare's builds,** connect the repo with `main` as the production branch, no builds for other
  branches, and `npm run deploy` as the deploy command. Merging to `main` then deploys.
- **`WORKERS_DEV=off`**, as a build variable, turns off the `workers.dev` address of a site that has its
  own domain.
- **Every deploy is production.** There is no staging copy. `npx wrangler rollback` brings back the last
  version's code, not its migrations, so keep a migration safe for the code already live.
- **No rollback goes past a change to `migrations` in `wrangler.jsonc`,** which makes or drops a Durable Object
  class. Cloudflare refuses every version from before it, so deploy such a change by itself.
