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

3. Create the local database, then start it:

   ```bash
   npx wrangler d1 migrations apply DB --local
   npm run dev
   ```

4. Open <http://localhost:8787/setup> and make an account. The setup code is `setup`.

The library starts empty. Files you upload are kept in `.wrangler/`, beside the database.

## Import music and video

Set `SYNTHWAVES_CLIENT_ID` and `SYNTHWAVES_SECRET_KEY` to an API key's values, then run one of these. Make the key on your library's Settings page. Each explains its options with `--help`. Say which library is yours with `--host`, or set `SYNTHWAVES_HOST`.

| Command             | What it uploads                |
| ------------------- | ------------------------------ |
| `bin/import_music`  | A folder of music              |
| `bin/import_video`  | One video                      |
| `bin/import_videos` | A folder of videos             |
| `bin/import_audio`  | The audio of tracks on YouTube |

`import_audio` also needs [yt-dlp](https://github.com/yt-dlp/yt-dlp).

`npm run process` does the slower work on files already uploaded, such as reading tags and converting formats.

## Work on it

```bash
npm test            # every test, against a local database
npm run typecheck
npm run lint
```

Every pull request runs these on GitHub, and merging to `main` deploys synthwaves.fm. The details of each part are in [`docs/`](docs), and [`CLAUDE.md`](CLAUDE.md) says which file covers what.

## Host your own

Your library, on your own Cloudflare account. Expect to need their paid Workers plan: checking a password takes more processing time than the free one allows.

### From GitHub

1. Fork this repository.
2. In the Cloudflare dashboard, create a Worker from your fork. Use `main` as the production branch, turn off builds for other branches, and set the deploy command to `npm run deploy`.
3. The first deploy makes your database, file storage and secrets. Its log ends with a setup code.
4. Open `/setup` on your site's address, and make your account with that code.

To update, press "Sync fork" on GitHub.

### From a terminal

Your coding agent can do this for you: the front page of [synthwaves.fm](https://synthwaves.fm) has a prompt to give it. You need Node 26, and R2 turned on in your Cloudflare dashboard.

1. Get the code:

   ```bash
   git clone https://github.com/lbpdevcodes/synthwaves.git
   cd synthwaves
   npm ci
   ```

2. Sign in to Cloudflare, then see which accounts you have:

   ```bash
   npx wrangler login
   npx wrangler whoami
   ```

   If there are several, set `CLOUDFLARE_ACCOUNT_ID` to the one to use, for this deploy and every later one.

3. Check that the account has no Worker named `synthwaves-api` that isn't this library. The deploy would replace it.

4. Deploy:

   ```bash
   npm run deploy
   ```

   The first one makes your database, file storage and secrets. It prints your site's address, and ends with a setup code.

5. Open `/setup` on that address, and make your account with the code.

To update, run `git pull`, `npm ci` and `npm run deploy` in the same folder. Keep to the way you started: the other one can make a second, empty library.

### Your settings

Your own domain and settings live in your Cloudflare dashboard, so updates leave them alone. [`docs/deployment.md`](docs/deployment.md) has the details.

## License

[MIT](LICENSE). Parts that come from other projects are listed in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
