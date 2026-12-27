# synthwaves

The server and web app behind [synthwaves.fm](https://synthwaves.fm): a personal library for music and video, running on Cloudflare Workers.

- **Web app** for your music, playlists and videos, with controls big enough for a car's touch screen.
- **Subsonic API**, so existing Subsonic music players can connect.
- **REST API and an MCP server**, so scripts and AI assistants can search and edit the library.
- **Import commands** that upload music and video from your computer, converting video on the way.
- **Automatic details** from MusicBrainz and Apple Music.

It is built with TypeScript, [Hono](https://hono.dev) and React. The library lives in D1 and the files in R2.

It started as a Rails app and still gives the same API answers, which is why Rails comes up in the code and docs.

## Run it locally

You need Node 26. The import commands and their tests also need [ffmpeg](https://ffmpeg.org).

1. Install the dependencies and make a settings file:

   ```bash
   npm ci
   cp .dev.vars.example .dev.vars
   ```

2. In `.dev.vars`, set `SECRET_KEY_BASE` to the output of `openssl rand -hex 64`.

3. Create the local database:

   ```bash
   npx wrangler d1 migrations apply DB --local
   ```

4. Add an account, since there is no sign-up page. This one is `me@example.com` with the password `synthwave`:

   ```bash
   HASH=$(node -e 'console.log(require("bcryptjs").hashSync("synthwave", 12))')
   npx wrangler d1 execute DB --local --command "INSERT INTO users (email_address, password_digest, created_at, updated_at) VALUES ('me@example.com', '$HASH', datetime('now'), datetime('now'))"
   ```

5. Start it, then open <http://localhost:8787>:

   ```bash
   npm run dev -- --local-upstream localhost:8787
   ```

The library starts empty. Uploading and playing files also needs an R2 bucket and its keys in `.dev.vars`.

## Import music and video

Set `SYNTHWAVES_CLIENT_ID` and `SYNTHWAVES_SECRET_KEY` to an API key's values, then run one of these. Each explains its options with `--help`. They upload to synthwaves.fm unless you pass `--host`.

| Command             | What it uploads                |
| ------------------- | ------------------------------ |
| `bin/import_music`  | A folder of music              |
| `bin/import_video`  | One video                      |
| `bin/import_videos` | A folder of videos             |
| `bin/import_audio`  | The audio of tracks on YouTube |

`import_audio` also needs [yt-dlp](https://github.com/yt-dlp/yt-dlp).

`npm run process` does the slower work on files already uploaded, such as reading tags and converting formats.

There is no screen for making API keys or Subsonic passwords yet. A key is a row in the `api_keys` table, with its secret stored as a bcrypt hash, and a Subsonic password is the `subsonic_password` column in `users`.

## Work on it

```bash
npm test            # every test, against a local database
npm run typecheck
npm run lint
```

Every pull request runs these on GitHub, and merging to `main` deploys synthwaves.fm. The details of each part are in [`docs/`](docs), and [`CLAUDE.md`](CLAUDE.md) says which file covers what.

## Host your own

The aim is that anyone can fork this, connect it to their own Cloudflare account, and take updates with GitHub's "Sync fork". It isn't that simple yet:

- **Works now:** `npm run deploy` creates your own database and keeps it on later deploys.
- **Still by hand:** the storage bucket and its keys, the first account, and API keys. [`docs/deployment.md`](docs/deployment.md) lists what to set.

Expect to need Cloudflare's paid Workers plan, since checking a password takes more processing time than the free one allows.

## License

[MIT](LICENSE). Parts that come from other projects are listed in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
