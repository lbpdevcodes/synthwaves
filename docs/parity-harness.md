# Parity harness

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
