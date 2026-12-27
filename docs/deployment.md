# Deployment

- **Nothing in the repo belongs to one account.** `wrangler.jsonc` names no domain, database id or
  bucket, so a fork deploys to its owner's account and takes updates without conflicts.
- **`npm run deploy`** (`scripts/deploy/`) migrates the database, then deploys. A new site is deployed
  first, which makes its database and buckets, and then migrated. Later deploys keep them. The script
  reads the database's id from the Worker as deployed, since Wrangler can't migrate without one, and
  stops if it can't tell whether the site exists.
- **What a site sets in its own dashboard,** which deploys leave alone:
  - its domain, under the Worker's Settings, Domains & Routes;
  - `STORAGE_ENDPOINT` and `STORAGE_BUCKET`, as variables;
  - the secrets listed in `.dev.vars.example`. Setting one redeploys the live version with its old
    vars, so change the storage vars and secrets together, then deploy straight away.
- **On Cloudflare's builds,** connect the repo with `main` as the production branch, no builds for other
  branches, and `npm run deploy` as the deploy command. Merging to `main` then deploys.
- **`WORKERS_DEV=off`**, as a build variable, turns off the `workers.dev` address of a site that has its
  own domain.
- **Every deploy is production.** There is no staging copy. `npx wrangler rollback` brings back the last
  version's code, not its migrations, so keep a migration safe for the code already live.
