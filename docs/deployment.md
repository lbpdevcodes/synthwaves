# Deployment

- **Every deploy is production.** There is no staging copy, and workers.dev and preview
  URLs are off.
- **Merging to `main` deploys** (Workers Builds, since 2026-12-27). It runs
  typecheck, lint and the tests, applies the D1 migrations, then runs
  `npx wrangler deploy`, which builds the React app. A failed step stops it.
  Other branches don't build. `npx wrangler rollback` brings back the last
  version's code, not its migrations, so keep a migration safe for the code
  already live.
- **Secrets** are listed in `.dev.vars.example`. Setting one redeploys the live version
  with its old vars, so change the storage vars and secrets together, then deploy
  straight away.
- **`wrangler d1` commands find the database through `wrangler.jsonc`'s id.**
  To delete or create one by name, run wrangler from outside the repo.
