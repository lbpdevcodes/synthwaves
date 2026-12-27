# synthwaves-api

The TypeScript port of synthwaves.fm, on Cloudflare Workers. The Rails app at
`../synthwaves` is the reference for every behavior. It has been stopped since
2026-12-27, and the Worker alone serves synthwaves.fm.

## Project management

The maintainer's board, production notes and operating steps live outside this repo.
On a machine without them, the import below is skipped.

@~/software/synthwaves-ops/api/CLAUDE.md

- Commits and code comments name cards as `SYN-n`. The board is private.
- **A deploy reaches synthwaves.fm itself.** The route `synthwaves.fm/*` sends every
  request to the Worker, and needs the domain's proxied DNS record. Touch no DNS record
  or other zone setting without the user's go-ahead.
- Put no account detail, backup location or other production fact in this repo.

## Commands

```bash
npm test                 # Vitest: the Worker in workerd against a local D1, the scripts in Node
bin/import_video --help  # the import commands: import_video, import_videos, import_audio, import_music
npm run typecheck        # tsc --noEmit, for the Worker and for web/
npm run build:web        # build the React app into public/app/ (wrangler dev and deploy run it)
npm run lint             # ESLint, then Prettier --check
npm run format           # Prettier --write
npm run dev              # wrangler dev, on a local D1 in .wrangler/
npx wrangler d1 migrations apply synthwaves --local   # migrate the dev database (parity's Worker too)
npx wrangler types --strict-vars=false   # regenerate worker-configuration.d.ts after editing wrangler.jsonc
```

## Architecture

- **One Worker,** in Hono. `src/index.ts` mounts each surface. Subsonic is
  mounted at both `/rest` and `/api/rest`.
- **Subsonic** (`src/subsonic/`):
  - `app.ts`: one route answers GET and POST for every method, with or without
    `.view`, and looks the method up in the `METHODS` table. An unknown method
    gets a 404. A new method is one entry in `METHODS`.
  - `authentication.ts`: error 40 unless the MD5 token (`t`, `s`) or the
    password (`p`, plain or `enc:` hex) matches the user's plaintext
    `subsonic_password`, as in Rails' `SubsonicAuthentication`.
  - `params.ts`: the query string plus a form-encoded body. For a repeated key,
    the last value wins, as in Rails; `all(key)` reads every value
    (`param_values`, for `videoId=1&videoId=2`). Rails parses params while it
    authenticates, so a query or body that sends a key both plain and with
    brackets (`videoId` and `videoId[]`), or isn't URL-encoded UTF-8, is a
    plain 400 before any method runs.
  - `envelope.ts` and `xml.ts`: the `subsonic-response` envelope. JSON only when
    `f=json`, otherwise XML, and errors go out with HTTP 200.
- **REST** (`src/rest/`, mounted at `/api/v1`):
  - `app.ts`: each route that needs a user carries the `signedIn` middleware.
    The check is never applied across the whole of `/api/v1`, so a path the API
    doesn't have stays a 404, as Rails' router answers, never a 401.
  - `authentication.ts`: `BaseController#authenticate_with_jwt!`. Rails strips
    every `Bearer ` from the header, so a bare token passes. Anything else gets
    401 `{"error":"Unauthorized"}`.
  - `tokens.ts`: HS256, an hour long, signed with the `SECRET_KEY_BASE` secret, not
    Rails' `secret_key_base`. The apps never read inside a token, and they mint
    again after a 401, so the tokens Rails minted die once at the cutover.
  - `auth.ts`: `auth/token` reads `params` (query, form or JSON), and
    `native_token` reads the body only.
  - `rate-limit.ts`: Rails' `rate_limit`, as a fixed window that opens with the
    first request. Rails counts in its cache. The Worker counts in the D1 table
    `rate_limits`, its own table that Rails doesn't have.
  - `respond.ts`: `render json:` text. Under `load_defaults` 8.1 and later,
    Rails escapes neither `<>&` nor U+2028/U+2029, so `JSON.stringify` matches.
    Every answer is `application/json; charset=utf-8`.
  - Reads follow the controller's statements with literal values, as Subsonic's
    do. Blueprinter views live in `serializers.ts`: the identifier, then the
    fields by name.
  - `pagination.ts`: Pagy 43, as Rails answers it on the copy.
    - `page` goes through `to_i`, and anything below 1 becomes 1. A page past
      the end answers an empty list.
    - `per_page` is 24 by default (a playlist's tracks: 50), at most 100.
      Below 1 is a 500, as Pagy raises.
  - `listing.ts`: a paged relation's two statements, Pagy's `count(:all)` and
    the ordered page (`pageOf`). A `DISTINCT` relation (the tracks genre
    filter) counts over its own select, as Active Record writes it.
    `listPage` adds an index action's `Orderable` sort and default paging.
  - `ordering.ts`: `Orderable`. `sort` is any column of the table, else
    `created_at`; `direction` is asc or desc, else desc.
  - A JSON body that doesn't parse answers a plain 400. Rails draws its HTML
    error page there, which comes with the UI phase.
- **Import API** (`src/import/`, mounted at `/api/import`): what `bin/import_*`
  and the push rake tasks send. Tracks, playlists, direct uploads, uploads in
  parts (`src/storage/multipart.ts`), videos and subtitles. Attaching a direct
  upload reads its first 4 KB to name its type (`src/storage/identify.ts`,
  `Blob#identify`), in REST's track create too; a file storage never received
  answers 503. A video goes in `processing` unless the CLI sent its details and
  thumbnail and `VideoConversionStrategy` would keep it as it is
  (`src/videos/`). Otherwise `synthwaves process` converts it on the Mac.
- **Import commands** (`bin/import_*`, `scripts/import/`): run on the Mac by
  Node, with an API key (`SYNTHWAVES_CLIENT_ID`, `SYNTHWAVES_SECRET_KEY`,
  `--host`). Ports of the Rails repo's scripts, with the same flags.
  - `import_video` and `import_videos` convert here first, with the settings
    `npm run process` uses (`scripts/lib/video.ts`). `import_videos` keeps
    `synthwaves-uploaded.log` and `synthwaves-titles.txt` in the folder.
    `import_video` shares the log, beside the video: it skips a file already
    sent to that server (same name and size) unless `--again` is given.
  - `import_audio` fetches YouTube tracks' audio with `yt-dlp`.
  - `import_music` is Rails' `rake library:push`. It keeps the local files
    unless `--delete` is given, where Rails always deleted them. Its
    `synthwaves-uploaded-music.log` names each song sent by its file's MD5, so
    a rerun sends none twice. `--delete` asks the server first.
  - `scripts/lib/` is what they share with `npm run process`: the API client,
    uploads (in parts over 5 GB), ffmpeg arguments and tags. `npm run process`
    still sends every file in one PUT.
  - Ctrl-C aborts one signal, which every request and command takes. Clean up
    in `finally` or `catch`, and catch only `ScriptError` to carry on.
- **MCP** (`src/mcp/`, mounted at `/mcp`): stateless JSON-RPC 2.0, an API key
  over HTTP Basic, 60 requests a minute per client. `gateway.json` is Rails'
  own `initialize` and `tools/list`, dumped from the mcp gem, so the 28 tools'
  names, descriptions and schemas are Rails' word for word, except that
  `update_tracks` takes 50 edits, not 500 (D1 runs at most 1,000 statements an
  invocation, and an edit costs about 10: a batch counts as one); keep that
  when dumping again; `schema.ts` checks
  arguments with json_schemer's wording. Reads use the REST listings and
  serializers. Most writes call the ported REST action in-process
  (`rest-client.ts`: `restV1.request` with a minted token), so a 404 is
  "Record not found" and a 422's messages are the tool's error. A secret that
  passed bcrypt is remembered by its SHA-256 against the digest it matched
  (`api_key_checks`), so later requests skip bcrypt's cost 12.
  `upload_track`'s description, Rails' word for word, says embedded tags
  are read automatically. On the Worker that happens when
  `synthwaves process` next runs, and the arguments still win.
- **Web** (`src/web/`, mounted at `/`): what the apps open in a web view, and
  what the React app (below) reads.
  - `/session/new` is a plain login page (Hono JSX, `pages.tsx`). Turbo loads
    from `public/assets/turbo.min.js`, the build in the turbo-rails gem
    production runs (8.0.23, MIT, `turbo.LICENSE`), since Hotwire Native drives
    the iOS Profile tab through Turbo. The `assets` binding serves `public/`
    before the Worker.
  - Signing in (`POST /session`, 10 tries per address in 3 minutes, the form's
    Origin checked) adds a `sessions` row and sets a `session_id` cookie signed
    with `SECRET_KEY_BASE`. It lasts 400 days, a browser's limit, where Rails'
    `permanent` says 20 years. Rails' own cookies don't open a Worker session;
    the apps keep their Subsonic credentials, so nobody signs in again at the
    cutover.
  - `/api/v1/native/credentials` trades that cookie for the Subsonic
    credentials (`WebCredentialFetcher.swift`), and redirects to the login page
    without one, as Rails does.
  - `/profile` says who is signed in, with Sign out (a POST with
    `_method=delete`).
  - `/up` (the apps check it before connecting) and the Hotwire Native path
    configuration.
  - The Mac app's files (`releases.ts`), from the private R2 bucket
    `synthwaves-releases` (the `RELEASES` binding): `/download` is the latest
    disk image, `/appcast.xml` the Sparkle feed installed copies read, and
    `/releases/<file>` the version that feed names. To change a file, upload it
    with `npx cf r2 objects`; it needs no deploy.
  - **Plain HTTP goes to HTTPS, on every path** (`force-ssl.ts`, Rails'
    `force_ssl`). GET and HEAD get a 301 and other methods a 308, and every
    HTTPS answer the Worker makes carries HSTS (two years, subdomains
    included).
    - Loopback hosts are left alone, for tests, `wrangler dev` and parity.
    - Files `public/` serves are answered before the Worker runs, so they get
      neither the redirect nor HSTS.
    - Rails' exemption for `/up` isn't ported: only kamal-proxy's health check
      used it.
- **The React app** (`web/`, Phase 5): the whole library, for the car's touch screen first (SYN-188). Home,
  Playlists, Artists, Albums, Videos and Search in a rail, with the player bar at the foot; a phone gets
  the rail as bottom tabs. Editing playlists and uploading stay with the other clients.
  - **Built** with Vite, React, React Router, TanStack Query and Tailwind v4
    over Rails' `scheme.css`, copied as it is. It builds into `public/app/`,
    which git ignores. It has its own tsconfig, with DOM types and React JSX.
  - **Touch rules, at every width,** since the car's browser is about 800 px wide and reports a mouse
    (SYN-119): a target is at least 64 px each way, a row 72 px, text 18 px (a phone's tabs are smaller). Nothing depends on hover, a
    long press or a swipe, and every screen fits 600 px of height. `check-layout.ts` (below) checks them.
  - **Served by the Worker.** It answers the paths in `src/web/app-pages.ts` itself,
    with the shell (`ASSETS`, `/app/`) after checking the session cookie. A new page needs its path
    there and in `web/src/main.tsx`.
    Signed out, it redirects to the login page and remembers the path
    (`return-path.ts`, Rails' `return_to_after_authenticating`), so
    signing in lands back there. A sign-in with nowhere to return lands on
    `/profile`, as the iOS Profile tab expects.
  - **Never** put an `index.html` at the root of `public/`, and never use
    the assets' SPA fallback: either would answer `/` and other navigations
    before the Worker.
  - **Its data** comes from `/web/*` (`src/web/library.ts`), with the
    session cookie. `/api/v1` stays Rails' word for word for parity, and
    takes only a Bearer token. A 401 reloads the page, which leads to
    sign-in and back. Every write checks its Origin (`csrf()`). The routes:
    - `GET /web/home`, `/web/search?q=`, and `/web/shuffle` (500 random songs).
    - `GET /web/playlists`, `/web/artists` and `/web/albums`, each whole, and
      each with `/:id` for one with its songs. The app sorts and filters.
    - `GET /web/favorites`, and `PUT` or `DELETE /web/favorites/:id` for a song.
    - `GET /web/covers/:id`: an image by its blob id, through the Worker, so
      the browser keeps it for a year. Only the visitor's own covers.
    - `GET /web/tracks/:id/audio`: a redirect to the signed file. An
      `<audio>` sends the cookie, never a header, and a same-origin source
      needs no CORS on the bucket.
    - `POST /web/plays`: records a play, as `PlayHistoriesController#create`
      does.
    - `GET /web/videos`: what to continue, the folders and the movies. A folder with `tv` videos is a
      show, any other a collection. `GET /web/shows/:id` answers either, in order.
    - `GET /web/videos/:id`, its `/file` (a redirect signed for six hours, since a film is asked for in
      pieces), its `/subtitles/:id`, and `PUT /web/videos/:id/position`. Positions are the ones Subsonic
      bookmarks (`src/videos/playback-position.ts`). Under a minute, or past 95%, a video starts over.
  - **The music player** (`web/src/player/`) is one `<audio>` element in
    `PlayerProvider`. It has no Web Audio and no `crossorigin`, because the
    bucket has no CORS.
    - The queue, shuffle, repeat, Previous's 3-second rule, the gain (attenuate-only,
      as Rails without the EQ) and the play rule (half the track or 240 s)
      are plain modules, tested in `test/web-app/`.
    - The queue lives in localStorage under `synthwaves.queue`. Rails' old
      player left `playerQueue` on the same origin, in another shape.
    - MediaSession (`media-session.ts`) gives the lock screen and the car
      the title, artist and album, and play, pause, previous, next and
      seek, with the playback state and position.
  - **The video player** (`web/src/pages/video.tsx`) fills the screen. It pauses the music and takes the
    car's buttons until it closes. It saves its place every ten seconds, on pause and on close, and says
    so plainly when a video won't start, as some cars block video while moving.
  - **Browser checks** (`scripts/browser/`) drive a headless Chromium over the DevTools protocol, and
    sign in with `SYNTHWAVES_EMAIL` and `SYNTHWAVES_PASSWORD`:
    - `check-layout.ts` opens every screen at 800x600, 1200x720 and 390x844, with a song in the player
      and a video's player held waiting, and reports small targets, rows and text, overlaps, and
      anything off the screen. It plays and changes nothing. `--shots <folder>` keeps pictures.
    - `check-playback.ts --playlist <id>` plays a playlist with real clicks and no autoplay
      flag: sign-in, Play, the next track at the end, a restored queue fetching nothing until Play, the
      lock screen's previous and next, and the bar's fit. It records plays. Locally the dev keys can't
      read storage (`InvalidAccessKeyId`), so `--stand-in key=file.mp3` (or `*=file.mp3`) answers
      storage's host with local files.
  - **The shell carries `turbo-visit-control: reload`.** The login page
    runs Turbo, and without it Turbo renders the shell itself after
    sign-in, running the app's script before `#root` exists (React error
    299).
- **Background work** has no Solid Queue. Rails' jobs become rows in
  `pending_work`, a table of the Worker's own (`src/work/queue.ts`):
  - **Queued** by the write that would enqueue the job, in its batch. A new
    track (`newTrackWork`) queues `tags` unless the tags came with it. It also
    queues `convert_audio` for webm, ogg, wav, aac or wma, else `loudness`,
    and always `musicbrainz`. Attaching audio to a track queues
    `audio_details`, and a video filed `processing` queues `convert_video`.
  - **The Mac's kinds:** `synthwaves process` (`npm run process`,
    `scripts/process/`) does every kind but `musicbrainz` and `apple_music`.
    - It signs in with an API key (`SYNTHWAVES_CLIENT_ID`,
      `SYNTHWAVES_SECRET_KEY`, `--host`), then lists the work
      (`GET /api/import/work`), oldest first. Each item comes with an
      hour-long signed URL for its file.
    - It takes one item per listing, so a long conversion never leaves the
      next URL expired. It downloads the file, runs the Rails job's own
      ffmpeg and ffprobe arguments, uploads what it made, and reports
      (`POST /api/import/work/:id`).
    - Tags come from music-metadata, mapped to `MetadataExtractor`'s fields
      (`tags.ts`); a FLAC's bitrate is WahWah's figure.
    - A failure goes back as `/failure`, which counts the try. After three,
      the item is no longer listed; a failed `convert_video` marks the video
      `failed`.
    - It exits 1 when anything failed, and does nothing when nothing waits.
  - **Results** (`src/work/results.ts`, `video-results.ts`) apply what the
    jobs would have saved: tags through the artist and album resolver (the
    uploader's own fields win), a converted file in place of the old, whose
    blob waits for the purge sweep; loudness; and a video's details and
    thumbnail.
  - **Enrichment runs** are triggered manually with `POST /api/import/enrichment/run` and the dedicated
    `ENRICHMENT_TRIGGER_SECRET` bearer token. The endpoint is operator-only and IP-rate-limited; it does
    not accept an ordinary user API key. Uploads only enqueue work and never call MusicBrainz or Apple Music.
    It runs both kinds side by side in `waitUntil`, which Cloudflare cancels 30 s after the answer, so it
    takes no new track after 20 s. A run that is cut off blocks its kind for two minutes (`RUN_LEASE_MS`).
  - **Crons,** each mapped to its job in `scheduled` (`src/index.ts`):
    - every five minutes, MusicBrainz and Apple Music, side by side, as a fallback to manual runs;
    - at :17 each hour, the blob purge sweep;
    - at 3am, the backup.
  - **MusicBrainz** (`src/enrichment/`) ports
    `MusicBrainzEnrichmentJob`.
    - Each run takes up to 25 waiting tracks, those tried least first. It
      waits `MUSICBRAINZ_INTERVAL_MS` (1,100 ms) before each request and
      stops after 45 s.
    - A 503 or 429 waits its `Retry-After` (at most 10 s) and tries again,
      since MusicBrainz's global limiter sheds load often.
    - Three refusals in a row, or no connection, stop the run. The track
      waits, with the try counted, and its tenth such try marks it failed.
    - Any other error marks it failed at once, as Rails' rescue does,
      including a 4xx MusicBrainz gives the search itself.
    - The score is Rails': title, artist, duration and a flat track-number
      term, with no album. Ties go to the first result, as Rails' `max_by`
      does.
    - Not a Cloudflare Queue: tests reach the Worker through a loopback, so
      a consumer would call musicbrainz.org mid-test. Workers bill CPU, not
      the waits.
    - Both enrichers share the run (`work-run.ts`): 25 at most, tried least
      first, 45 s, ten unavailable tries. A track MusicBrainz is done with
      queues `apple_music`, as Rails' `ensure` does. Expiring claims and per-kind
      run leases in `enrichment_claims` and `enrichment_runs` prevent overlapping
      or stale runners; their track and queue changes commit in one batch. These
      operational tables are not backed up, while `pending_work` remains durable.
      A result that can't be saved marks its track failed, and the run goes on.
  - **Apple Music** (`apple-music.ts`, `apple-music-enricher.ts`) ports
    `AppleMusicEnrichmentJob`.
    - The search is the US catalog, five songs for the cleaned "artist
      title", signed with an ES256 developer token. The token is made each
      run from `APPLE_MUSIC_TEAM_ID`, `APPLE_MUSIC_KEY_ID` and
      `APPLE_MUSIC_PRIVATE_KEY` (the .p8). Until all three are set, the work
      waits.
    - A match files `apple_music_id` and `content_rating`, and the ISRC and
      release year only where the track has none.
    - A refused token (401, 403), 429, 5xx or no connection counts as
      unavailable, so wrong keys fail no track. Another 4xx fails the
      track.
    - The language guess from lyrics (`LanguageDetectorService`, the
      `whatlanguage` gem) isn't ported. Only the web UI's language filter
      reads it.
- **The database is D1:**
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
    one value `wrangler.jsonc` gives it.

## Production data

- **Storage:** the Worker stores into an R2 bucket through its S3 API. Every object sits
  at the bucket's root, named by its `active_storage_blobs.key`. The bucket has no public
  address, so only the Worker's presigned URLs reach a file.
- R2 refuses a multipart upload whose parts, the last aside, differ in size
  (`InvalidPart`). `partSizeFor` always gives equal parts.
- **Importing a snapshot of the Rails database:**
  1. Decrypt the one Rails-encrypted column from the Rails checkout:
     `cd ../synthwaves && bundle exec ruby ../synthwaves-api/scripts/decrypt-rails-fields.rb <snapshot> <keys.json>`
  2. Load it: `node scripts/import-production.ts --snapshot <snapshot> --field-keys <keys.json> [--remote]`.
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

## Deployment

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

## Parity with Rails

- **Same URLs and response shapes.** Every API keeps its Rails URL and response
  shape, so the iOS app, the Mac app, MCP clients and `bin/import_*` work
  unchanged. Read the Rails controller and serializer before porting an
  endpoint.
- **Subsonic XML must match byte for byte** what Rails' `Builder::XmlMarkup`
  renders: scalars as attributes, nested values as child elements, and an
  explicit closing tag on every element (never `<x/>`). To see Rails' exact
  output, run the formatter's code under `bundle exec ruby` in `../synthwaves`.
  - **Escaping is Builder 3.3's:** a character outside XML's Char production
    becomes U+FFFD; `&`, `<` and `>` are escaped everywhere; and in attributes a
    newline becomes `&#10;`, a carriage return `&#13;` and `"` becomes `&quot;`.
    Non-ASCII stays literal UTF-8. A nil attribute is written as `name=""`.
- **Subsonic methods:**
  - **Where they live:** `src/subsonic/methods.ts` maps each method name to a
    function that takes `{ db, user, params }` and returns the response hash.
    Each group, browsing for example, lives in its own module.
  - **Order:** keep Rails' ORDER BY, which is binary for names. Where Rails
    leaves the order to the query plan, copy its SQL from `log/development.log`
    and confirm the order with the parity harness.
  - **Ruby semantics:** port them exactly. `.compact` drops only nil (it keeps
    `""`, `0` and `false`). `name[0]&.upcase` is the first code point, upcased.
  - **Ruby's string methods live in `src/lib/ruby.ts`.** The Rails app runs
    Ruby 4.0, so check a doubt with its `ruby -e`.
    - `strip` removes ASCII whitespace and NULs from both ends, and no other
      space.
    - `downcase` maps each character on its own, with no final sigma. Use it,
      never `toLowerCase`, wherever Ruby downcases.
    - `blank` is `[[:space:]]`: NEL counts as a space, and the byte order mark
      doesn't.
    - `toF` is `String#to_f`: the number a string starts with, after ASCII
      whitespace, with single underscores between digits ("1_000.2_5" is
      1000.25), and 0.0 when it starts with none.
- **REST params:**
  - **Reads** use `allParams` (`src/rest/request-params.ts`): flat string values,
    with the query string's over the body's, as Rails merges them.
  - **Writes** use `railsParams` (`src/rest/rails-params.ts`), a port of Rails
    8.1's `ParamBuilder`: nested keys (`a[b]`, `a[]`, `a[][b]`), a JSON body's
    own types with nulls dropped from lists, a non-object JSON body under
    `_json`, and the query string over the body, then the path over both.
  - **Wrapping:** pass a wrapping (the model's key and its column names) for
    a controller Rails wraps. A JSON body's attributes then also arrive under
    the key, as `wrap_parameters` does, unless params already has it. Forms
    are never wrapped.
  - **`require` and `permit`:** `requireHash` answers 400 for a missing or
    blank key. `permitScalars` keeps only scalars.
  - **Rails' crashes:** throw `RailsCrash` where Rails would raise an error its
    controller doesn't rescue. The answer is the status ActionDispatch's
    `rescue_responses` gives that error. `RecordInvalid` (a `create!` that
    fails) is a 422. Anything unlisted, such as calling `permit` on a string,
    is a 500.
  - **Order:** a write reads params before it finds its record, so a body
    Rails can't parse is a 400 even for an unknown id.
  - **Ids:** `idParam` casts an id param as `find` does: a string by how it
    starts, a number truncated, true as 1. `findOwned` takes one.
  - **Attribute casts** (`src/rest/active-model.ts`) are Active Model's:
    `castText` (true is "t"), `castInteger` ("3x" is 3, a blank is nil) and
    `castFloat` ("1.5e2x" is 150.0, through `toF`). Rails' SQLite adapter
    stores a NaN or an Infinity as text (`storedFloat`), and its JSON answers
    null for one.
- **D1 batches:** a write that is one Rails transaction runs as one
  `db.batch()`, which is a transaction too. A batch counts as one query
  against the per-invocation limit (1,000 on Workers Paid), however many
  statements it holds. Each statement is still capped at 100 KB of SQL and
  100 bound parameters, and the whole batch at 30 seconds.
- **Destroys** (`src/rest/cascade.ts`) port `dependent: :destroy` as
  statements over subselects of ids, never lists of ids, deleting children
  before parents in one batch.
  - **Counters:** a playlist loses one entry per destroyed entry, and its
    `updated_at` stays. Positions keep their gaps.
  - **Attachments:** `has_one` finds one row with no ORDER BY, from the
    uniqueness index. So of a record's duplicate attachments, only the one
    with the lowest `blob_id` goes, and the copy has 12 tracks with two.
  - **Blobs wait for the purge sweep** (`src/storage/purges.ts`). Where Rails
    queues `ActiveStorage::PurgeJob`, every statement that detaches a blob
    first records its id and key in `blob_purges`, in the same batch, and the
    blob row stays, as on the parity server, which never runs jobs. A cover the
    API removes is purged at once, as in Rails: its row goes then, and only
    its object waits. The hourly cron (`scheduled` in `src/index.ts`) deletes
    recorded blobs' rows and objects, keeping a blob an attachment uses again,
    and only when `PURGE_BLOBS` is `on`, as it is since the cutover. Nothing
    else deletes from the bucket but an upload's own
    unfinished parts and the 3am backup, which deletes its own from a week
    before. Rails also deletes an image blob's `variants/<key>/`
    prefix; tracked variants (the default since Rails 6.1) leave it empty, so
    the sweep doesn't list it.
  - **Taggings:** an album's and an artist's taggings stay, since only Track
    declares the association.
- **`tracks_search` never loses a row.** `TrackSearchIndexService.remove`
  binds the id as text, and the index stores integers, so it matches
  nothing. A destroy leaves its tracks' rows, and an artist renamed or an
  album moved or retitled adds a row for each of its tracks and keeps the old
  ones. A track's own update (`TrackUpdate`) adds none: it saves the track
  twice in one transaction, and the second save clears `saved_changes` before
  `after_update_commit` reads them. The Worker does the same, for parity.
  SYN-152 fixes the index after the cutover.
- **Uploads** (`src/storage/uploads.ts`, `bucket.ts`) build the blob as
  Active Storage does:
  - a 28-character base36 key and the file's MD5;
  - the name Rack reads: percent escapes decoded when every `%` starts one;
  - the type from `src/storage/marcel.ts`, a port of Marcel 1.1.0 over its own
    tables. Regenerate them with `scripts/marcel-tables.rb` if Marcel changes.
    The bytes' type wins unless the declared type or the name's type is a
    child of it;
  - metadata `{"identified":true,"analyzed":true}`. Rails analyzes an upload
    in the request; its width, height and audio fields are left out, since
    nothing reads them.

  The Worker puts the object before it writes the rows, so a failed upload
  leaves no row. Rails reads an audio upload's tags (WahWah) in the request.
  The Worker files the track as Rails files a file with no tags: titled by
  its name, under "Unknown Artist" and "Unknown Album"
  (`src/rest/track-uploads.ts`). It queues `tags`, and `synthwaves process`
  refiles the track when it reads them. Parity cases use files WahWah reads
  nothing from.
  - **Import's `audio_file` dedupes by file name.** Rails' multipart import
    looks for the same track by its tags before filing it. The Worker
    can only look by the name it files under. No client sends that shape:
    `push_library.rake` sends `signed_blob_id` with its own tags, which
    dedupe as Rails does.

- **after_commit callbacks run in the order Rails saved the records,** after
  the whole transaction. A write that saves several records adds its index
  rows in that order. In a merge (`src/rest/merges.ts`) the order is:
  - each source album, by id. One that folds into a twin gives a row for
    each track it moved, and one that moves gives `reassign_tracks_to_artist`
    (every track on it, guests too, credited to the target, with no
    timestamp), then a row for each of its tracks;
  - then the tracks the sweep moved, by id. A swept track on a moved album
    gets its second row here.

## Parity harness

`parity/` runs Rails and the Worker side by side on the same production snapshot,
sends both the same requests (`parity/requests.ts`), and reports each
difference. A surface is ported when its cases match.

```bash
node scripts/import-production.ts --snapshot <snapshot> --field-keys <keys.json>   # load local D1
node parity/setup.ts --snapshot <snapshot>   # Rails' copy, a parity API key in both, credentials
parity/state.sh save                         # keep both databases, servers stopped
parity/start.sh                              # Rails on 3037 (from ../synthwaves), Worker on 8787
npm run parity -- --only subsonic/           # all read cases, or one surface
node parity/writes.ts                        # the write cases, then restore:
parity/stop.sh && parity/state.sh restore && parity/start.sh
parity/stop.sh
```

- **The Rails side:** `parity/rails-server.rb` boots the main Rails checkout in
  development, with throwaway keys and with `DATABASE_URL` pointing at
  `tmp/parity/rails.sqlite3`, so the checkout itself never changes.
- **Rails runs no jobs:** `rails-server.rb` sets Active Job's test adapter, so a
  write's jobs (conversion, enrichment, blob purges) are recorded and never run.
  Development would queue them in its own Solid Queue database, where a local
  job worker would run them against the developer's data. Its storage is the
  local Disk service, so no bucket is touched.
- **The copy's blobs name the `linode` service,** and Active Storage builds a
  blob's service after an attach commits (`mirror_blob_later`). Development
  has no key for it. `rails-server.rb` and `rails-sql.rb` make `linode` a Disk
  service under `tmp/parity/storage` and the default for new blobs, so an
  upload on either side names `linode`. The Worker under `start.sh` sends its
  bucket writes to `parity/storage-sink.ts` (port 9137,
  `STORAGE_UPLOAD_ENDPOINT`), which answers like the bucket and keeps nothing.
  Nothing reaches the network. The sink keeps what each PUT sends, in memory,
  and answers a GET (a Range of it), so attaching a direct upload can read the
  file. A blob made in the run reads its random key as `<key>`.
- **A case can use the answer before it** (`chain: { from, param }`): the
  previous case's value under `from`, read before masks, goes in as `param`.
  A direct upload case with `upload` (base64) PUTs that file to the URL each
  server answered, as a client does before filing it.
- **A write case can send files** (`files` in `parity/requests.ts`): a
  multipart body of the params, then each file from base64.
- **Write cases** (`parity/write-cases.ts`, run by `parity/writes.ts`) go one at
  a time, in order, Rails first. A case passes when the answers match and the
  tables it names match row for row in both databases (`parity/tables.ts`
  reads Rails' copy and the Worker's local D1 file). A timestamp from the run on
  reads as `<now>` on both sides, so a row one side touched and the other didn't
  still differs, but a row made during the run can't show whether a later case
  touched it: use a record from the copy for that. The run stops at the first
  failure unless `--keep-going`.
- **`tracks_search` is compared twice.** The import rebuilds the index, so the
  copy's rows sit at different rowids on the two sides, and the table diff
  sorts by track. After every case, the rows each side added are also
  compared in the order they went in (`appendedDifference`), which is Rails'
  after_commit order.
- **A shuffle** can't match Rails row for row, so its case names the playlist
  (`shuffles`). That playlist's entries are left out of the `playlist_tracks`
  comparison. Each side must instead keep the same entries, tracks and
  timestamps, number them 1..N, and change the order. A `track_order` case
  with the original order follows it, so the two sides agree again.
- **The table guard** (`TableGuard`) also checks, after every case, that each
  table both databases hold changed by as many rows and as high a rowid on
  both sides, and each autoincrement counter by as much. A write to a table no
  case names fails. It counts from the run's start because the copies can
  differ before it: the Worker's holds an old parity API key.
- **Writes change both databases:** `writes.ts` marks `tmp/parity/dirty`, and
  `run.ts` refuses to run until `state.sh restore`. `state.sh` copies
  `tmp/parity/rails.sqlite3` and `.wrangler/state/v3/d1` to `tmp/parity/saved/`
  and back, with both servers stopped. Save once after `setup.ts`.
- **Ports:** `start.sh` refuses to start when 3037 or 8787 is taken. Another
  session may be using it, so never kill a server you didn't start.
- **Rails must answer ok:** a case passes only when Rails answers 2xx or 3xx,
  plus `status="ok"` on a Subsonic path, and the Worker answers the same. Two
  servers failing alike is no parity. A case about an error says `expect: "error"`.
- **Stopping:** `stop.sh` stops only the pids `start.sh` recorded, and the
  processes under them.
- **Node runs the scripts by stripping types,** so `tsconfig.json` sets
  `erasableSyntaxOnly`: no parameter properties, enums or namespaces.
- **Masks:** a case's `masks` hide only what is meant to differ (signed URLs,
  tokens). Data values, timestamps included, must match.
- **Generated cases:** `parity/generated.ts` makes cases from the snapshot, so
  every id the apps could ask for is compared, not a few picked by hand. It
  covers every artist and album, and a spread of songs. A full Subsonic run is
  about 18,400 cases and takes about 6 minutes with `--concurrency 6`. The run
  prints failures and a count per surface. `--verbose` lists every case.
- **Known Rails crashes are neutralized in both copies, never matched:**
  `setup.ts` gives the six playable tracks with no duration a duration of 0,
  because Rails' `sum(&:duration)` raises on them and answers 500 for any page
  or list holding them (SYN-128). A Vitest test pins the Worker's own handling.
  Each such fixture change names its card.
- **Random answers** (`compare: "count"`) match on status and list sizes only.
- **Rails' 500 pages** (`compare: "status"`) match on status only. Rails draws
  them in HTML, and its error pages wait for the UI phase.
- **D1 binds at most 100 parameters** per statement, and local D1 enforces it.
  Lists of ids go into the SQL as integer literals (`src/db/id-list.ts`).
- **Statements copied from Rails carry literal values** (`src/db/literal.ts`),
  as Rails sends them, never `?` binds. SQLite plans a bound LIKE pattern
  differently from a literal one, and with no ORDER BY the plan decides the
  order (SYN-130: search3's albums came back in another order with binds).
- **An ORDER BY with ties names its tiebreak** when Rails' plan decides one, as
  All Tracks (title, then id) and Podcasts (newest, then id) do. SQLite's sort
  keeps ties in the order the plan read them. Parity proves the tiebreak, and a
  mutation to it fails there.
- **A Float column is a `RubyFloat`** (`src/lib/ruby.ts`): XML writes it as
  Ruby's `Float#to_s` (`1289.0`, `1.0e+15`), JSON as the plain number.
- **A param in a WHERE goes through `integerForWhere`**, Active Model's cast:
  `"3abc"` is 3, and `"abc"` or a blank is NULL, so `folder_id = NULL` matches
  nothing. `find(params[:id])` reads `toI`.
- **A method may answer with a whole `Response`**, such as getVideoSubtitle's
  WebVTT, and parity counts a Subsonic answer with no envelope as a success.
- **Media answers redirect straight to the bucket** (`src/storage/`): a
  presigned GET for `<bucket>.<endpoint host>/<blob key>` (after `STORAGE_PREFIX/` when one is set), five
  minutes long, with Active Storage's `response-content-disposition`
  (`content-disposition.ts`, i18n's transliteration table) and
  `response-content-type`. Rails takes two hops (its blob URL, then the bucket).
  The apps store none of these URLs. Images come at their own size, whatever
  `size` asks. aws4fetch is used only in `presign.ts`. Vars are in
  `wrangler.jsonc`, and the key is the secrets `STORAGE_ACCESS_KEY_ID` and
  `STORAGE_SECRET_ACCESS_KEY` (any values in `.dev.vars` will do for parity).
  The deploy vars name R2. Tests pin their own Linode-shaped values in `vitest.config.ts`, so a deploy change moves no fixture.
- **Blob URLs in REST answers** (`url_for(attachment)`) come from
  `blobRedirectUrl` in `src/storage/blob-redirect.ts`:
  - Rails' path, `/rails/active_storage/blobs/redirect/<signed id>/<filename>`,
    with the request's origin. Rails reads `APP_HOST` instead.
  - The signed id is Rails' message, `{"_rails":{"data":<blob id>,"pur":"blob_id"}}`,
    in base64url, with an HMAC-SHA256 under `SECRET_KEY_BASE`. It never expires.
  - The filename is sanitized, then escaped as Journey's `escape_segment`.
  - The route answers a 302 to `blobUrl` with `Cache-Control: max-age=300, private`,
    and takes `?disposition=attachment`. A URL Rails issued gets a 404 here.
- **`parity/rails-sql.rb` prints the SQL Rails runs** for a Ruby expression on
  the parity copy, values inline. Copy statements from it instead of rebuilding
  them. Its output carries data from the copy, so keep it out of commits. A
  write runs for real and commits, callbacks and all, so touch
  `tmp/parity/dirty` first and restore the copy after.
- **Parity rewrites blob redirect URLs** in any JSON answer, on both sides, to
  `blob:<id>/<filename>`. The id is decoded from the signed message, so two
  servers with different secrets and hosts still compare.
- **Parity's `compare: "blob"`** decodes the blob id from Rails' signed redirect
  and checks that the Worker's URL names that blob's key. `expect: "either"`
  lets Rails answer either way, for outcomes that depend on the data.
- **A song list can repeat a track.** A few production tracks hold two audio
  attachments, so joins count them twice, as Rails' counts do. `songEntries`
  keeps repeats and loads in parts of 2,000 ids, under D1's 100 KB statement cap.
- **Album lists** (`src/subsonic/album-list.ts`) run the statements Rails
  logged: a listable list pages in two steps (DISTINCT ids, then the eager load
  in first-appearance order), so SQLite breaks ties as it does for Rails.
- **When parity runs** (since 2026-12-15): once at the end of a phase, over the
  main flows the apps, the CLIs and MCP clients use. A card's proof is its
  Vitest tests, seen failing first. Port what real clients send; malformed
  input gets a plain 4xx, or a 500 where Rails crashes, without matching
  Rails' exact answer.

## Testing

- **Test-first:** every behavior gets a test that is seen failing, then passing.
- **The plugin:** tests use Vitest with `@cloudflare/vitest-plugin`. It replaced
  `@cloudflare/vitest-pool-workers`; don't install the old name, which is
  deprecated and wants Vitest 4.
- **Two projects** (`vitest.config.ts`): `cli` runs `test/cli/` in Node, for
  scripts that spawn ffmpeg or read files; `worker` runs the rest in workerd.
  `test/cli/support/fake-synthwaves.ts` plays the server and storage. Tests
  that need ffmpeg are skipped without it.
- **Calling the Worker:** tests run inside workerd. `test/apply-migrations.ts`
  applies `migrations/` to the test D1. Call the Worker with
  `exports.default.fetch(url)` from `cloudflare:workers`, and reach bindings
  with `env` from `cloudflare:test`.
- **Seeding:** a test seeds its own rows in `beforeEach`. `test/support/rest.ts`
  makes API keys at bcrypt cost 4. bcryptjs reads the cost from the digest, and
  Rails' cost 12 takes about 200 ms a check.
- **MCP:** `test/support/mcp.ts` signs in with an API key (`createMcpKey`) and
  calls a tool (`callTool`), reading its text as JSON when it is.
- **D1's query limit:** a Worker invocation may run 1,000 D1 queries, a batch
  counting as one, and local D1 doesn't enforce it. `test/support/d1-queries.ts`
  counts them as Cloudflare does, so a test can hold a long input under it (a
  YouTube import of 1,100 videos, 50 `update_tracks` edits).
- **Storage:** `test/support/bucket.ts` fakes the bucket: PUT, GET with a Range,
  HEAD, DELETE, and S3 uploads in parts. `failNext(403)` makes the next request
  fail; a 5xx would be retried by aws4fetch.
- **Time:** `vi.useFakeTimers({ toFake: ["Date"] })` moves the Worker's clock too
  (token expiry, rate-limit windows), since it runs in the test's isolate.

## Gotchas

- **MD5:** WebCrypto has no MD5, so Subsonic tokens use `node:crypto` through
  the `nodejs_compat` flag.
- **Install scripts:** npm asks before running a package's install script. The
  allowed ones are recorded in `package.json` under `allowScripts`, including
  workerd and esbuild, which download their binaries. A new version of either
  needs `npm install-scripts approve <pkg>`.
