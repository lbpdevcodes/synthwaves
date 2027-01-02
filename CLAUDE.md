# synthwaves-api

The TypeScript port of synthwaves.fm, on Cloudflare Workers. It was ported
from a Rails app, stopped on 2026-12-27, whose API answers it keeps.

## Project management

The maintainer's board, production notes and operating steps live outside this repo.
On a machine without them, the import below is skipped.

@~/software/synthwaves-ops/api/CLAUDE.md

- Commits and code comments name cards as `SYN-n`. The board is private.
- **The maintainer's deploy reaches synthwaves.fm itself.** The route `synthwaves.fm/*`, set in the
  dashboard, sends every request to the Worker, and needs the domain's proxied DNS record. Touch no DNS record
  or other zone setting without the user's go-ahead.
- Put no account detail, backup location or other production fact in this repo. Anyone can host it, so
  a domain, id or bucket name in `wrangler.jsonc` would break their deploy.

## Commands

```bash
npm test                 # Vitest: the Worker in workerd against a local D1, the scripts in Node
bin/import_video --help  # the import commands: import_video, import_videos, import_audio, import_music
npm run typecheck        # tsc --noEmit, for the Worker and for web/
npm run build:web        # build the React app into public/app/ (wrangler dev and deploy run it)
npm run lint             # ESLint, then Prettier --check
npm run format           # Prettier --write
npm run dev              # wrangler dev, on a local D1 in .wrangler/
npx wrangler d1 migrations apply DB --local   # migrate the dev database
npm run types            # regenerate worker-configuration.d.ts after editing wrangler.jsonc or .dev.vars.example
npm run deploy           # migrate and deploy, to the account wrangler is signed in to
```

## Architecture

- **One Worker,** in Hono. `src/index.ts` mounts each surface. Subsonic is
  mounted at both `/rest` and `/api/rest`.

## Rules that apply everywhere

- **Test first.** Every behavior gets a test that is seen failing, then passing.
- **Every API keeps its Rails URL and response shape.** Subsonic XML matches Rails byte for byte.
- **D1 binds at most 100 parameters** per statement, and caps a statement at 100 KB.
- **Never** put an `index.html` at the root of `public/`: it would answer `/` before the Worker.

## Docs

The details live in `docs/`. Read the file for what you are changing before you change it, and
keep it true when the behavior changes. Put new detail there, not here.

| Read this                                                               | Before you work on                                                    |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------- |
| [architecture/subsonic.md](docs/architecture/subsonic.md)               | `src/subsonic/`                                                       |
| [architecture/rest.md](docs/architecture/rest.md)                       | `src/rest/`, `/api/v1`                                                |
| [architecture/import.md](docs/architecture/import.md)                   | `src/import/`, `bin/import_*`, `scripts/import/`                      |
| [architecture/mcp.md](docs/architecture/mcp.md)                         | `src/mcp/`                                                            |
| [architecture/web.md](docs/architecture/web.md)                         | `src/web/`: sign-in, sessions, HTTPS, downloads                       |
| [architecture/react-app.md](docs/architecture/react-app.md)             | `web/`, the `/web/*` routes, the players, touch rules, browser checks |
| [architecture/connect.md](docs/architecture/connect.md)                 | `src/connect/`, `/web/playback`: what a listener plays on any device  |
| [architecture/background-work.md](docs/architecture/background-work.md) | `src/work/`, `src/enrichment/`, `scripts/process/`, the crons         |
| [architecture/database.md](docs/architecture/database.md)               | `migrations/`, `src/db/`                                              |
| [api-compatibility.md](docs/api-compatibility.md)                       | any API behavior: response shapes, params, destroys, uploads          |
| [architecture/storage.md](docs/architecture/storage.md)                 | `src/storage/`, media URLs, blob links                                |
| [testing.md](docs/testing.md)                                           | any test                                                              |
| [production-data.md](docs/production-data.md)                           | storage, snapshot imports, backups, D1 limits                         |
| [guides/](docs/guides/README.md)                                        | what a library's owner sees or runs: apps, imports, MCP, backups      |
| [deployment.md](docs/deployment.md)                                     | a merge to `main`, a migration, a secret                              |
| [gotchas.md](docs/gotchas.md)                                           | dependencies, or MD5 in a Worker                                      |
