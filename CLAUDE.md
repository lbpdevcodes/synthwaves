# synthwaves.fm

Music streaming web application built with Rails 8.

## Project Management

Every piece of work in this repo runs through a card on the Synthwaves kanban
board: project 13, board 15, at https://hooks.wynston.ai/synapse/boards/15. No
behavior change, fix, feature, refactor or production run starts without a card.

- The rule: `.claude/rules/project-management.md`
- The column ids, the tool calls and the traps: the `synthwaves-board` skill
- Access key: `config/go_synapse_api_key` (gitignored, mode 600)

## Common Commands

```bash
bin/dev                  # Start dev server (Rails + Tailwind watcher)
bundle exec rspec        # Run full test suite
bundle exec rspec spec/models/   # Run model specs only
bin/rails db:migrate     # Run migrations
bin/rails db:seed        # Seed database
bin/setup                # Install deps, prepare DB, start server
bundle exec standardrb   # Lint Ruby code
bundle exec brakeman     # Security scan
```

## Architecture

- **Rails 8.1** with Propshaft asset pipeline
- **Hotwire**: Turbo for navigation, Stimulus for interactivity
- **Importmap** for JavaScript (no bundler)
- **Tailwind CSS** via tailwindcss-rails
- **ViewComponent** for reusable UI components (app/components/)
- **SQLite** for all databases (primary, cache, queue, cable)
- **Solid Queue/Cache/Cable** for background jobs, caching, and WebSockets
- **Pagy** for pagination
- **Flipper** for the `:open_registration` feature flag (sole remaining flag)

### Key Gems

- **wahwah** - Audio metadata extraction
- **ffmpeg** - Audio format conversion (handled by AudioConversionJob)
- **ahoy_matey** - Analytics/event tracking
- **madmin** - Admin panel at `/admin`

## Domain Models

```
Artist
  has_many :albums
  has_many :tracks
  validates name uniqueness

Album
  belongs_to :artist
  has_many :tracks (dependent: :destroy)
  has_one_attached :cover_image
  validates title uniqueness scoped to artist

Track
  belongs_to :album
  belongs_to :artist
  has_one_attached :audio_file
  has_many :playlist_tracks, :favorites, :play_histories

Playlist
  belongs_to :user
  has_many :playlist_tracks (ordered by position)
  has_many :tracks (through: :playlist_tracks)

PlaylistTrack  -- join table with position column

User
  has_many :playlists, :favorites, :play_histories, :api_keys, :sessions
  has_secure_password
  theme column ignored (ignored_columns); the API always answers User::API_THEME

Favorite  -- polymorphic (favorable: Track | Album | Artist)
PlayHistory  -- records play events per user/track

APIKey
  belongs_to :user
  has_secure_password :secret_key
  client_id format: "bc_" + 32 hex chars

Session  -- tracks user_agent, ip_address
Current  -- ActiveSupport::CurrentAttributes holding current session/user
```

## Authentication

Four authentication layers:

1. **Web sessions** - Signed HTTP-only cookies via `Authentication` concern. Session records track user_agent and ip_address.

2. **JWT API** (`/api/v1/`) - Client authenticates with `client_id` + `secret_key` to `POST /api/v1/auth/token`. Returns HS256 JWT (1-hour expiry) using `JWTService`. API requests use `Authorization: Bearer <token>` header. Validated in `API::V1::BaseController`.

3. **Subsonic API** (`/rest/` and `/api/rest/`) - Username via `:u` param (email_address). Two auth methods: MD5 token (`:t` + `:s` salt) or plaintext password (`:p` param, optional hex encoding with `enc:` prefix). Uses `subsonic_password` field on User. Response format controlled by `:f` param (JSON or XML).

4. **MCP Server** (`/mcp`) - HTTP Basic with API key `client_id`:`secret_key` (long-lived, unlike the 1-hour JWTs). Stateless JSON-RPC 2.0 via the `mcp` gem; a fresh `MCP::Server` is built per request in `AgentGatewayController`. Gateway code lives in `app/services/agent_gateway/` (named AgentGateway, not Mcp*, because `mcp` is inflection-risky for Zeitwerk). Tools are thin user-scoped wrappers over existing services/models. See `docs/api/mcp.md`.

## Design System

The app wears one color scheme, with no themes to switch. **Every color, backdrop, shadow and font value lives in `app/assets/tailwind/scheme.css`**, and nothing else in `app/` names a color. Templates name roles (`bg-surface text-ink`), so a new scheme is an edit to that one file.

The scheme is synthwave at night, calmed (cards SYN-109 and SYN-111): night grounds under a violet grid, off-white and lavender-gray copy, Barlow Condensed for display type and Figtree for text. Each accent has one job: periwinkle acts (buttons, play), and a lighter periwinkle links; pink marks where you are (bubblegum) and fills the landing's icon tiles (flamingo and coral, alternating); violet only tints (the grid, the glow), since violet text reads 3.2:1 on midnight; orchid, a softer violet, glows under album art and the landing receipt. The sunset gradient belongs to the hero wordmark and the visualizer.

`scheme.css` has three tiers:

- **Palette** (`--palette-*` in `:root`): the scheme's own colors, named for how they look. These aren't `--color-*` tokens, so no utility like `bg-sky` exists. Only roles reach a template.
- **Roles** (`@theme static`): named for their job. `--color-*: initial` drops Tailwind's own palette (gray, red, white, black…), so the roles are the only color utilities. `static` emits every token, so scripts can read one no utility uses.
- **Backdrops and lifts** (`:root`): `--backdrop-app`, `--backdrop-hero`, `--hero-interactive`, `--art-lift`, `--receipt-lift`, `--brand-gradient`, `--brand-glow`, `--hero-fade`, `--panel`, `--chart-fill`, `--chart-fill-x`, `--brand-chrome`. The `app-backdrop`, `hero-backdrop`, `hero-fade`, `panel-backdrop`, `chart-fill`, `chart-fill-x`, `art-lift`, `receipt-lift` and `brand-wordmark` utilities in `application.css` read them. `visualizer_controller.js` reads `--visualizer-base`, `--visualizer-mid` and `--visualizer-top`. Both layouts put `app-backdrop` on the body. `application.css` holds structure only.

| Role | Job |
| --- | --- |
| `ink` / `muted` / `faint` | headings and body copy / secondary copy / placeholders and disabled text |
| `surface` / `canvas` | sidebar, top bar, tab bar, cards, player, inputs, modals / landing sections, the solid color under the app's backdrop |
| `raised` / `raised-strong` | wells, secondary buttons, chips, row hover / hover on raised |
| `line` / `line-strong` | borders and dividers / input and control outlines |
| `primary` / `primary-hover` | the main action as a fill: primary buttons, play buttons, the now-playing tint |
| `primary-strong` | where you are, as a mark or text: the selected tab, checkbox and range fills, the favorite star, stat figures |
| `interactive` | what you can act on: links, hover, focus rings, progress |
| `success` / `warning` | success and warning messages only |
| `danger` / `danger-hover` / `danger-soft` / `danger-line` | errors and destructive actions: text or fill / a danger fill's hover / an error's ground / an error's border |
| `media` | the video stage and scrims over art |
| `scrim` | the veil under a modal (at 40%) |
| `decor-1` … `decor-5` | decoration fills only. `decor-1` (flamingo) and `decor-2` (coral) are the landing's icon tiles, one color per section, alternating: Features flamingo, Apple apps coral, Self-hosting flamingo (`static/landing/_feature`, `tile: :coral`). Each smart playlist's art is its icon on one of the five, in that fill's on- label (`SmartPlaylistsHelper::ART_CLASSES`). Coral is a fill only: as text it reads as `danger` |
| `headline` | a display line's accent text: the eyebrow line above each landing section heading (`static/landing/_heading`) |
| `on-<fill>` | the label on that fill, for each of `primary`, `primary-strong`, `interactive`, `success`, `warning`, `danger`, `media` and `decor-N` |

The rules:

- **A fill's label is its `on-` role:** `bg-primary text-on-primary`, `bg-danger text-on-danger`. A template never decides whether a fill is light or dark.
- **Copy is `ink`, `muted` or `faint`.** `primary` and `decor-N` are fills, never text: a mark or text that says where you are is `primary-strong`, and a link is `interactive`.
- **Focus rings are `interactive`.** A ring inset on a primary fill is `on-primary` (the TV filter's selected segment).
- **Under `hero-backdrop`** (fullscreen now playing and the screensaver), `--color-interactive` is the scheme's `--hero-interactive`, for a hero where the usual interactive color reads under 3:1. Copy on the hero is `ink`, or sits on a `surface` card, as fullscreen now playing's does.
- **The landing hero is the skyline image** (`hero2.webp`, full-bleed), not `hero-backdrop`. Only the wordmark (the page's h1), one line and the two buttons sit on it, at its foot, where `hero-fade` turns the picture into night, so the sun and the city stay clear (card SYN-110). The pitch is the first band under the hero.
- **The artist banner** (`ArtistBanner::Component`) puts copy over a picture too: the artist's cover, blurred, under a `bg-media/40` scrim and `hero-fade`, with the name and pills at its foot and the back link on a `bg-media/60 text-on-media` chip. `contrast_spec` can't measure a picture, so check a change to it by eye on a bright cover.
- **The brand gradient and glow have one home:** the hero's wordmark (`Logo::Component` at size `:lg`, through the `brand-wordmark` utility). Every other wordmark is `ink`.
- **Landing sections open as the original page did:** an eyebrow in `headline` over a centered heading in the display face's capitals, through `static/landing/_heading`. Feature and pillar titles are the display face, in `ink`.
- **The panel (`panel-backdrop`) is the landing's two app cards.** It holds ink and muted copy only: links, errors and faint text fall under 4.5:1 near its top, so modals stay on `surface`.
- **Chart bars wear the chart gradient,** peach to pink: `chart-fill` for bars that grow upward, `chart-fill-x` for bars that grow sideways (`BarChart::Component`).
- **Alpha tints** stay Tailwind opacity modifiers on roles (`bg-success/10`, `border-interactive/40`).
- **`BrandHelper`** repeats two things the page head can't read from CSS: the font stylesheet (`FONT_URL`, for `--font-display` and `--font-body`) and `META_COLOR`, the scheme's `--brand-chrome`. The layouts and the PWA manifest read them.

`spec/design_system/` holds the scheme to these rules:

- `contrast_spec` measures every role pair from `scheme.css`: copy 4.5:1 on surface, canvas and raised (ink and muted on raised-strong too), outlines, focus and faint icons 3:1, every on-label on its fill, ink and `--hero-interactive` on every hero stop, ink and muted on every `--panel` stop. A failure names the pair and its ratio. `color_spec` pins the WCAG and oklch arithmetic.
- `palette_spec` checks `app/`, the scaffold templates in `lib/templates` and `public/*.html` (not the admin engine's views, which load madmin's own stylesheet) for:
  - no Tailwind color, white or black
  - no color value (hex, `rgb()`, `oklch()`…) outside `scheme.css` and `brand_helper.rb`
  - each fill wearing its own on- label
  - no copy in a fill-only role
  - no retired names (`neon-*`, `data-theme`, `sky-wash`…)
  - `brand-wordmark` nowhere but `Logo::Component`
- `scheme_consumers_spec` checks the code outside the stylesheets: every custom property a script reads exists, the plain stylesheets' `--color-*` reads exist, `BrandHelper` agrees with the scheme, and `scheme.css` declares a `color-scheme` (light or dark) that matches the canvas, so the browser draws its own scrollbars, select popups and checkboxes to suit.

### Changing the scheme

1. Edit `app/assets/tailwind/scheme.css`: palette values, role assignments, backdrops, fonts.
2. Run `bundle exec rspec spec/design_system`. Fix any pair `contrast_spec` names, by changing a value or pointing the role at another palette color.
3. If `--brand-chrome` or a font family changed, update `app/helpers/brand_helper.rb`. `scheme_consumers_spec` fails until they agree.
4. Rebuild (`bin/rails tailwindcss:build`) and look at the landing page, a list, a form with an error, the player and fullscreen now playing.

**Error pages are app views, so they wear the scheme** (card SYN-108):

- `config.exceptions_app` is `ExceptionsApp`. It asks Rails' own `PublicExceptions` first, which still answers JSON and XML with `{"status":404,"error":"Not Found"}`. With no page in `public/`, it passes every other request on to `ErrorsController`, which draws `errors/show` in `layouts/error` as HTML, whatever format was asked for.
- `ErrorsController` inherits `ActionController::Base`, so an error never asks for a sign-in. It runs above the cookie, session and CSP middleware, so the layout carries no CSRF, CSP or importmap tags.
- `ErrorPage` holds the words for each status: 400, 404, 422 and 500 have their own, and any other status gets its reason phrase. `allow_browser` renders the same page with `ErrorPage::UNSUPPORTED_BROWSER`; a browser too old for the stylesheet sees it unstyled.
- Don't put a static `404.html` or `500.html` back in `public/`: `PublicExceptions` would serve it instead, and `palette_spec` fails on its colors.
- If the page itself raises, Rails answers with its plain-text 500.

App icons (`public/icon*.png`, `app/assets/images/icon.svg`) are brand art, outside the scheme: the striped synthwave sun in sunset orange, hot pink and violet, on night.

The iOS and Mac apps still read `theme` from the API, so `User::API_THEME` answers `"synthwave"` everywhere. The `users.theme` column stays, ignored by Active Record, until the apps stop asking. Their native chrome is dark, like the web scheme.

## Key Patterns

### App shell

The signed-in app is laid out like Apple Music (card SYN-115):

- **Sidebar** (`Sidebar::Component`, `aside.app-sidebar`), top to bottom:
  - the logo and search (`global_search_controller`);
  - Home and Radio;
  - Library: Recently Added, Artists, Albums, Songs, Podcasts;
  - Playlists: Favorites, Smart Playlists, All Playlists, then each of the user's playlists by name, with a + for a new one;
  - Watch: Videos;
  - at its foot, Stats and the user menu, which opens upward.
  The nav keeps its scroll from page to page (`scroll_memory_controller.js`, sessionStorage).
- **Phones and touch screens** get the phone shell: a top bar with the logo and the user menu (`_navbar`, `phone-top-bar`), a mini player, and the tab bar under it (`BottomTabBar::Component`: Home, Search, Library, Watch). The sidebar shows only at `min-width: 1024px` **and** `pointer: fine` (the `desktop:` variant in `application.css` repeats this query), so a touch screen keeps the phone shell at any width (an iPad).
- **A car's browser may not count as touch.** The car this app is played in most doesn't report `pointer: coarse`: its photos show the mouse-sized player, crossfade and sleep timer included (card SYN-119). Judged by which buttons the volume slider covered, it is about 770–820px wide. It gets the phone shell for its width, but none of the `coarse` rules: no 44px targets, no `coarse-hide`. Hide something from the compact shell with `desktop:` (show it only there), not with `coarse-hide`.
- **The player bar** (`Player::Component`) is a mini player on a phone, and three columns from md up: the track, the controls over the progress bar and its times, and the rest. The controls and the right column never shrink below what they hold (`1.6fr` and `1fr`, not `minmax(0, …)`), so on a narrow screen the title gives way, never a button; Cast and a podcast's speed control can appear at any width. Crossfade, the sleep timer and the visualizer show only in the desktop shell (`desktop:`). On touch from md up, the 44px buttons drop their gaps (`md:coarse:gap-0`).
- **`Navigation`** picks the current item for the sidebar and the tab bar alike. Each item has path prefixes, and the longest prefix that covers the path wins, at a `/`, `?` or `&` boundary: `/tv?tab=podcasts` is Podcasts, not Videos. The current item carries `aria-current="page"` and `text-primary-strong`.
- **Layout variables** in `application.css` (`--sidebar-w`, `--player-h`, `--tabbar-h`, `--shell-bottom`) place the sidebar, `.app-main`, `#player-bar`, `.page-pad`, the drawers (`above-player`) and the picture-in-picture video (`pip-dock`). Only CSS reads them: `scheme_consumers_spec` would ask `scheme.css` for any custom property a script reads.
- **The window stays the scroller.** The sidebar is fixed, with its own overflow, so Turbo's scroll restore and `turbo-refresh-scroll: preserve` keep working.
- **The native apps get none of it**: no sidebar, top bar, tab bar or player.
- **Page specs read `<main>`** (`page_content` and `page_html`, `spec/support/page_content_helpers.rb`), so the sidebar's text can't pass or fail them.

The Listen pages:

- **`/music` is the Library** (`LibraryOverview`): the categories, counted where a count means something, and the Recently Added albums (`Album.recently_added`, shared with Home). `/music?tab=X` answers 301 to the page that tab became, filters kept (`MusicController::TAB_PAGES`).
- **`/internet-radio` is Radio**: the user's own stations (`external_streams`) on a shelf above the station directory.
- **Index pages** open with `PageHeader::Component`: a back link, the title, a subtitle and the page's actions.
- **Album, playlist, smart playlist and song pages** open with `CollectionHero::Component`, in Apple Music's arrangement (card SYN-116): the art, the title, a byline in the link color, a small uppercase meta line, then the Play and Shuffle pills, the page's own actions and a More menu. A phone centers it all under the art. There is no eyebrow.
- **Play and Shuffle are labelled pills** (`PlayButtons::Component`, both `bg-primary`). They act on the page's `play-all` controller, which wraps the pills and the list, so they queue the rows on the page: up to 100 on an album page, 50 on a playlist or Songs page. A page that plays some other way passes its own button through the hero's `play_buttons` slot, with `PlayButtons::Component::PILL`.
- **Shuffle plays.** `play_all#shufflePlay` sends `queue:playAll` with `shuffle: true` from a random row, and the queue turns the player's shuffle on. Saving a new order is **Shuffle saved order**, in the More menu.
- **Album cards** are one partial, `albums/_card`, everywhere (Albums, Home, Library, Search, the artist page): the cover with a hairline ring, the title, and a subtitle (the artist, or the year where the artist goes without saying), with no box. It keeps the `collection-card` hooks, so the Albums grid's list view still lays them out.
- **`/artists` is an A–Z list**, as on the iPhone: a round picture and the name on each row, under letter headers when sorted by name (the default), 100 a page. `Artist.sorted` orders the name `COLLATE NOCASE`, since SQLite's byte order files "abba" after "Zed". `Artist#index_letter` drops accents ("Édith" under E) and files anything else under #; the page groups with `group_by`, so a name NOCASE sorts late still lands in its letter.
- **An artist's picture is `Artist#cover`**: the cover of their most recently added album that has one, read from loaded albums (`among:` takes a page's own).
- **The album page**: the hero's meta line is the genre and year. The list has no headings row; an album on more than one disc, sorted by track number, opens each disc with "Disc N" inside the rows container (the queue reads only song rows). Under it, the year and "12 songs, 48 minutes" (`DurationFormatter.words`), then a **More by** shelf of the artist's other albums (`Album#more_by_artist`, newest first). The Sort control stays, small and to the right, for podcast albums.
- **The artist page** opens with `ArtistBanner::Component`: a band across `<main>` (negative margins cancel its padding) of the artist's cover, blurred, under a `bg-media/40` scrim and `hero-fade`, with the name, the pills, favorite and a More menu at its foot and a back chip (`bg-media/60 text-on-media`) at the top. With no cover it is a plain `bg-raised` band. Then **Top Songs** (`Artist#top_tracks`: the ten most-played, then album order) as `TrackTile`s, then an **Albums** shelf, newest first (`Album.newest_first`).
- **Songs** (`/tracks`) has the pills under its title and counts the songs.
- **The song page** (`/tracks/:id`) is the hero (cover, title, artist, album and year), its Play the song's own `song-row`; favorite and add to playlist; Download, Enrich metadata (YouTube only), Edit and Delete in the More menu. Then the music video when there is one, the lyrics set large (`Lyrics::Component`'s `text_class`), and the details: track, disc, duration, bitrate, format, tags and the playlists the song is in.
- **Search** shows artists and albums on shelves, and the songs in a playable `TrackList`.

### Playback Event Chain (Stimulus)

Three Stimulus controllers coordinate playback via custom DOM events:

```
song_row_controller  -->  queue_controller  -->  player_controller
   play()                   playNow()              playTrack()
   dispatches               manages queue           controls <audio>
   "queue:playNow"          in localStorage          element, MediaSession
   "queue:add"              dispatches               API, records
                            "player:play"            play history
```

- **Queue persistence**: localStorage keys `playerQueue` and `playerQueueIndex`
- **MediaSession API**: Enables native OS media controls (lock screen, etc.)

### Loudness Normalization

Per-track playback gain, ReplayGain-style (analysis only, applied at playback):

- `LoudnessAnalyzer` runs `ffmpeg -af loudnorm` (analysis pass) and computes gain toward −14 LUFS, clamped to a −1 dBTP true-peak ceiling
- `LoudnessAnalysisJob` (conversion queue) stores `loudness_lufs` / `loudness_gain_db` on the track; enqueued at track create (formats needing no conversion), at the end of `AudioConversionJob`, and after `MediaDownloadJob`
- `Maintenance::LoudnessBackfillTask` backfills existing tracks
- Gain reaches the web player via `data-song-row-gain-db-value` → `track_builder.js` → queue → `player_controller`, which applies slider × gain as effective volume (attenuate-only unless the EQ graph is active)

### Equalizer (Web Audio)

The player bar EQ routes both recycled `<audio>` elements through a Web Audio graph (`app/javascript/helpers/audio_graph.js`): 5 bands (60Hz lowshelf, 250/1k/4k peaking, 12kHz highshelf) plus a per-element gain node that also carries loudness gain (full ±12dB when EQ is on) and crossfade ramps.

Constraints that shape the design:

- `MediaElementSource` requires CORS-clean media — while EQ is on, playback uses the `?proxy=1` same-origin stream URL (same trick as the visualizer), so no S3 bucket CORS changes are needed
- `createMediaElementSource` is one-way per element and element `volume`/`muted` stop affecting routed audio — output goes through the graph's per-element gain node (`_setOutputVolume` in `player_controller.js`)
- During AirPlay the device receives the element's flat feed; the local graph output is silenced so the two don't double up

### Modal Editing

Owners edit their own artists, albums and tracks in a modal over the current page:

- The layout carries an empty `<turbo-frame id="modal">`. Edit links target it with `data-turbo-frame="modal"` (Edit in `TrackActions::Component`'s More menu, `shared/_card_edit_link` on cards, Edit in a show page's More menu).
- An edit view renders through `shared/_modal_or_page`: inside `Modal::Component` when `turbo_frame_request?`, as a plain page when visited directly. `shared/_form_actions` makes Cancel close the modal; `shared/_delete_record` submits Delete as a full page (`data-turbo-frame="_top"`).
- `ModalForm#respond_saved` answers a save from the modal with `turbo_stream.refresh(request_id: nil)`, so the page under the modal morphs and the empty frame closes it. The `request_id: nil` matters: Turbo ignores a refresh carrying the id of its own request.
- `DestroyRedirect#redirect_after_destroy` returns to the referring page, or to the parent when the delete came from the record's own page.
- Track edits go through `TrackUpdate`, which routes title/artist/album/year through `TrackRetagService` so a track and its album keep the same artist. Artist and album are typed names (find-or-create in the owner's library).
- Album create and edit go through `AlbumSave`: the artist is a typed name resolved with `Artist.find_or_create_named!`, rolled back if the album fails to save.
- `ModalForm#respond_created` answers a create from the modal with a custom `<turbo-stream action="visit" location="...">` (registered in `application.js`), landing on the new record.
- Playlists use the same modal for New Playlist and Rename. Adding or removing a track, and "New playlist…" in a row's add menu, answer through `InPlaceRefresh#respond_in_place`: a Turbo request gets a flash ("Added to X.", "Already in X.", "Removed from X.") plus a refresh, so the user stays on the page. `Playlist#remove_track` closes the gap so positions stay 1..N.
- Playlist rows reorder by drag (`sortable_controller.js`, SortableJS pinned in `vendor/javascript`) or by Move up / Move down buttons. Both `PATCH /playlists/:id/tracks/:id` — a drag with the `position` it was dropped on (`Playlist#move_track!`), a button with a `direction` (`Playlist#step_track!`, which finds the real neighbour across pages and numbering gaps). Controls hide while the list is filtered. The API and MCP full-order rewrite share `Playlist#reorder!`.
- **Shuffle saved order**, in the playlist page's More menu, saves the playlist in a new random order (`Playlist#shuffle!`, through `reorder!`), so the list itself reads 1..N in shuffled order. It answers in place ("Shuffled X.") and leaves the play queue alone. With two or more tracks the order always changes. The REST API (`POST /api/v1/playlists/:id/shuffle`, meant for the iOS and Mac apps, which send every write through REST) and Subsonic (`shufflePlaylist`, a synthwaves extension) share it. The hero's Shuffle and the player bar's shuffle toggle only shuffle playback.
- **Smart playlists shuffle too**, saved on the server (card SYN-91):
  - Shuffle saved order on a smart playlist page (`POST /smart-playlists/:id/shuffle`) and Subsonic `shufflePlaylist` on `all`, `podcasts` or `favorites` save a `SmartPlaylistShuffle`: a seed per user and list, since these computed lists have no `playlist_tracks` to renumber.
  - A track's place is a hash of the seed and its id (`SmartPlaylistShuffle#arrange`). The list still picks its own tracks (Most Played stays the top 50), and a new member lands at a random place.
  - Web Favorites (every favorite) and Subsonic `favorites` (the streamable ones) share the `favorites` shuffle and agree on the order of the tracks they share.
  - A shuffle lasts until the next one, so a shuffled Recently Added no longer reads newest first.
  - The web page works from the ordered ids (`SmartPlaylistService.track_ids`), pages them with Pagy and loads the page `in_order_of` those ids.
  - `Subsonic::VirtualPlaylist` holds the three virtual playlists: names, tracks, entries and Shuffle.
- **A smart playlist page searches within its list** (card SYN-117). The box (`?q=`) is `CollectionLayout`'s, and it shows only when the list has songs. It has `autofocus: false`, so a plain visit leaves focus with the page. A visit that opens with `?q=` puts the cursor back in the box, as every `search_controller` box does:
  - `SmartPlaylistSearch` narrows the ordered ids to those `Track.search` matches by title, artist or album, so Most Played searches its own top 50, never the library.
  - Matches keep the list's order (a saved Shuffle included) and their place in the whole list as their number, as on a playlist, and the hero still counts the whole list.
  - A search with no match reads "No tracks found for "x".", and an empty list "No tracks match this playlist yet".
  - Play and Shuffle play the matches on the page, as on a filtered playlist.
  - Its page links open the whole page (`CollectionLayout`'s `page_link_frame: "_top"`), so page 2 starts at the top and keeps the search. Other `CollectionLayout` pages, Songs among them, still page inside their frame and keep the scroll.
- "Upload tracks" (album More menu, artist page) opens `track_uploads/new`: `bulk_upload_controller.js` direct-uploads several files, then `TrackUpload` files them as tracks in one album (titled by file name) and enqueues `MetadataExtractionJob` to read the tags — except for `AudioConversionJob::CONVERTIBLE_FORMATS`, whose conversion reads them.

### Video Folders

A `Folder` is a series of videos, ordered by `season_number` and `episode_number`. The web UI calls folders **Collections**, since one may hold a TV series or a set of films; models, routes, the import API and Subsonic keep "folder". Owners manage them in the modal, like the rest of the library:

- **TV → Videos is one grid** (`VideoLibrary`): the owner's collections and loose ready videos, sorted together by Date Added (a collection counts from its newest video), Title or Year (a collection counts its latest year; anything without a year comes last either way round), under one pager. All · Movies · TV · Other buttons, an Animated toggle (`animated=1`) and a genre select narrow it (`VideoFilter`): a video shows when it matches, a collection when anything inside it does, at any depth. The controls sit in `CollectionLayout`'s `filters` slot, inside the search form, so search, sort and the pager all carry them. `render @items` draws each with `folders/_folder` (`FolderCard`, a stacked edge and a "3 seasons · 24 videos" line) or `videos/_video` (`VideoCard`). A search also reaches the episodes inside collections, whose cards name the collection ("South Park · S3E2").
- **New Collection** (TV → Videos) opens `folders/new`. Creating one lands on its empty page, which offers **Upload videos**. Edit and Delete sit under the folder page's More menu and behind the pencil on `FolderCard`.
- **Collections nest, to any depth** (`Folder::Nesting`, `parent_id`): TV → South Park → Season 1. A collection holds collections and videos together.
  - The edit modal's **Inside** select picks the parent, and **New collection** under a collection page's More menu opens `folders/new?parent_id=`. A parent must be the owner's and never the folder itself or one inside it. That check reads the saved tree (`subtree_ids`), so an unsaved parent change can't loop it.
  - Names are unique within their parent, so two shows can each have "Season 1". The unique index is `(user_id, parent_id, name)`, and SQLite treats NULLs as distinct, so only the model validation stops two top-level folders sharing a name.
  - The Videos grid lists top-level collections (`VideoLibrary` through `Folder.browse`). A search reaches collections at any depth, and a nested one's card says where it sits ("in TV · 3 videos", `FolderCard`'s `show_parent:`). A collection's date on the grid counts only its own videos. A collection's page lists the collections inside it above its videos, and Back goes to its parent. Its card counts them ("1 collection · 2 seasons · 24 videos"), so a collection of collections isn't "Empty".
  - `FolderTree` orders a user's folders parents first and labels each by path ("TV › South Park"). The helper `current_folder_tree` builds it once per request for the pickers: `FolderMenu`, the video edit select, the Inside select and the Add videos checklist.
- **Deleting a collection moves what it holds up one level**: its videos and collections go into its parent, or, for a top-level one, its videos go back to the Videos grid and its collections become top-level. A `before_destroy` callback (prepended, before the `nullify` callbacks) does it and refuses when a collection would land beside one of the same name ("Can't delete South Park: TV already has one named Season 1."). Account deletion skips the callback (`destroyed_by_association`) and takes every folder. The confirmation (`folder_delete_confirmation`) and the flash both say what moved where (`folder_contents`). The model's two messages leave out the noun, because they also reach Subsonic, which says "folder".
- **Upload videos** opens `folder_uploads/new`: `bulk_upload_controller.js` direct-uploads the files, then `FolderVideoUploadService` files one video per blob in that folder, reading the season, episode and title from each file name (`FilenameEpisodeParser`). The page under the modal refreshes. The grid lists ready videos only, so the header counts the new ones as processing until `VideoConversionJob` finishes.
- A video's folder must belong to the video's owner (`Video#folder_in_same_library`), whichever path sets it: the web form, the import API or Subsonic.
- `Folder#cover` is the folder's own cover image, else its first ready episode's thumbnail, else the first cover among its subfolders by name. The card and the folder page both use it.
- **Moving videos.** Every video card (TV grid, folder grid) and the video page carry `FolderMenu::Component`, drawn in `VideoCard`'s `actions` slot beside the card link. It lists the owner's folders by path (`current_folder_tree`), marks the current one, and answers in place with a flash:
  - Picking a folder sends `PATCH /videos/:id/folder`, and "Remove from X" sends `DELETE /videos/:id/folder` (`VideoFoldersController`).
  - "New collection…" posts `folder[name]` with `video_ids[]` to `folders#create`, which then refreshes the page instead of visiting the new folder, as "New playlist…" does. A taken name explains itself in the flash.
  - Its forms submit with `data-turbo-frame="_top"`, because the grids sit inside the `tv-content` and `folder-videos` frames.
- **Add videos** on the folder page opens `folder_videos/new`, a checklist of `Folder#videos_to_add` (loose videos first, then other folders') filtered by `list_filter_controller.js`.
- The video edit page sets `season_number` and `episode_number`, which order a folder's videos.
- **Native apps manage folders over Subsonic** (`API::Subsonic::FoldersController`, documented in `docs/api/subsonic/video.md`): `getFolders`, `getFolder`, `createFolder`, `updateFolder` (`videoIdToAdd` / `videoIdToRemove`), `deleteFolder` and `getFolderCover`. `getFolders` stays one flat list; each nested folder carries `parentId`, and `createFolder` / `updateFolder` take one (sent empty on update, it moves the folder to the top level). A refused delete answers error 0. Moving goes through `Folder#add_videos` / `#remove_videos`, all or nothing. Subsonic clients repeat a parameter without brackets (`videoId=1&videoId=2`), which Rails collapses to the last value, so `param_values` in the Subsonic base controller reads the raw query string and form body. A missing parameter answers error 10 and a validation failure error 0.

### Video Type, Year, Genres, Animated and Poster

A video says what it is itself, so a folder only has to mean a collection (a franchise or a show), never a category:

- `video_type` is `movie` or `tv` (an enum). A video with none is "Other", such as a YouTube clip.
- `year` is the release year, from 1888 to five years out. It has the same name as `albums.year`.
- Genres are genre `Tag`s shared with tracks (`Video::Genres`), and a video can have several. `genre_names=` takes "action, Crime" or a list, lower-cases it, and replaces the video's genres. The taggings belong to the video's owner. Dropping a genre never deletes the shared tag.
- `animated` (boolean, default false) says how a video was made, not what it is about, so it is no genre: Shrek is animated, and a comedy. Naming "animated" as a genre (`genre_names=`: the edit page, the import API's `genres`, `--genre animated`) marks the video animated instead and leaves it out of the genres. A `before_validation` callback applies it, so the edit form's unticked Animated box, assigned after the genres, can't undo it.
- `cover_image` is a portrait poster. `Video#cover` is the poster, else the thumbnail. `VideoCard` draws a poster whole, over a blurred copy of itself, so its 16:9 box doesn't crop it. The line under the card's title opens with the year.
- The edit page sets all five (Animated is a checkbox). The show page reads "Movie · 2001 · Animated · comedy" (`VideosHelper#video_details`).
- **A new video gets a type and a year unless whoever files it gives one** (`Video::Defaults`, on create only). The rules:
  - A numbered episode is `tv`, a YouTube video gets no type, and anything else is a `movie`.
  - The year is the one in the file's release name (`ReleaseYear`), unless that is a year a video can't have (`Video.release_years`).
  - These cover every path: browser upload, folder upload, the import API (which also takes `video_type`, `year`, `animated` and `genres`), S3 recovery and YouTube imports.
  - Specs that need a video without a type use the factory's `:untyped` trait.
- `Video.by_genre(name)` finds the videos under a genre. On a relation, `Video.genre_names` lists the genres those videos use (`user.videos.genre_names` fills the grid's genre select).
- **Native apps read the type, year and genres over Subsonic** (`Subsonic::VideoSerializer.to_entry`, card SYN-68): `videoType`, `year` and `genres` (names, sorted), each left out when empty. The apps filter and sort the unpaged `getVideos` list themselves, so `getVideos` takes no type or genre params. `Video#genre_names` reads `taggings` in memory, so every list preloads `taggings: :tag`, and a spec holds `getVideos` to the same query count for 1 video as for 3. Subsonic doesn't serve the poster yet.
- `ReleaseYear.from(filename)` reads the year from a release file name: the last year ahead of the quality tags, never one that opens the name (`1917.2019` is 2019). It is the rule `VideoImport::VideoTitle` ends a title with, copied because `lib/cli` stays stdlib-only.
- `Maintenance::VideoLibraryBackfillTask` (`user_id`, `genre_folders` such as "Action, Animated") filled these fields for videos filed before they existed (`VideoLibraryBackfill`). A video in a collection of numbered episodes is `tv`, a YouTube video gets no type, and any other video is a `movie`. The nearest folder at or above a video named in `genre_folders` gives its genre (an "Animated" folder marks it animated instead), and its file name gives its year. It only fills blanks and adds genres, so it is safe to re-run. `#changes` is the dry run.

### Video Subtitles

An uploaded video's subtitles are `VideoSubtitle` rows (`label`, `language`, `kind` subtitles/captions, `vtt` text). The video page renders one `<track>` per row, so the browser's own captions menu switches them.

- **Served from the app, never storage.** Production streams the video from a presigned bucket URL on another origin, and a `<track>` only loads same-origin. `VideoSubtitlesController#show` renders the stored WebVTT itself; no bucket CORS needed.
- `SubtitleText` turns SRT or WebVTT bytes into WebVTT: it reads UTF-8, UTF-16 with a byte order mark, or Windows-1252; rewrites SRT timings; drops `<font>` and `{\an8}` tags a browser would print; and refuses a file with no cues.
- `SubtitleFilename` reads the label, language and kind from the file name against the video's own (`Canadian.fre.srt` → "French (Canadian)", `SDH.eng.HI.srt` → "English (SDH)" captions); `SubtitleLanguage` holds the language codes.
- `SubtitleImport` files one file (numbering a label the video already has). The edit page (add/remove) and `POST /api/import/videos/:id/subtitles` both go through it.
- **Native apps read them over Subsonic.** `getVideo` lists a video's tracks (`Subsonic::VideoSerializer.to_detail`, without the WebVTT text), and `getVideoSubtitle?videoId=&id=` serves one track's WebVTT. The list endpoints leave tracks out, since `getVideos` isn't paged. The Mac app draws them itself (card SYN-46); the iOS app doesn't show them yet (card SYN-42).

### ViewComponents

`TrackRow::Component` renders a track in list views with configurable options: `link_title`, `link_subtitle`, `show_album`, `hide_artist_if`, `show_duration`, `number`, `album_column` (the album in a column of its own from md up) and `show_art` (the cover by the title).

Every list of rows sits in a `TrackList::Component` (`album_column:`, `headings:`, `rows_data:`):

- **One grid** holds the headings (#, Title, Album, a clock) and the rows. Each row is a CSS subgrid of it, so every cell lines up under its heading, and a row renders only inside a TrackList.
- **The rows stay siblings** in one container. A row's play queues its siblings (`song_row#playTracks` reads `parentElement`), and the playlist page's `sortable` controller rides on `rows_data`.
- **A tap on a row's body plays** from that row; its links and buttons keep their own jobs, so the play button stays in sight on a phone.

`TrackActions::Component` draws favorite and add to playlist, then a More menu: Add to queue (`song-row#addToQueue`), Go to album, Go to artist, Download and Edit. A page adds its own items through `menu_items`: a playlist adds Remove from this playlist.

`TracksHelper#song_row_data` holds the `data-song-row-*` values the player reads (`track_builder.js`): id, title, artist, album, duration, cover, podcast, gain, stream, YouTube id and the native URLs. A `TrackRow`, a `TrackTile` and the song page's Play all carry them.

`TrackTile::Component` is a song in the artist page's Top Songs grid: the cover, the title, the album and year, and a `trailing` slot for `TrackActions`. Like a row, a tap plays from it and its siblings are the queue, so the page keeps all ten tiles in one container and runs the ranks down the columns with CSS (auto rows, so a short list leaves no gaps).

A list of tracks costs the same queries for 1 row as for 50 (card SYN-92):

- **Preload.** `TrackRow::Component::PRELOAD` names what a row and its `TrackActions` read: artist, album, cover and audio. A list preloads it, as the album, playlist, smart playlist, Songs, artist and search pages do.
- **Favorites.** The favorite button reads `current_user_favorite`, one lookup of the user's favorites per request.
- **The add-to-playlist menu loads when it opens.**
  - The row carries only the button and an empty `turbo-frame`. On open, `playlist_menu_controller.js` sets the frame's `src` from its `data-src`.
  - `GET /tracks/:track_id/playlist_menu` (`PlaylistMenusController`) answers with the playlists and the New playlist form.
  - Its forms submit to the whole page (`target="_top"`).
  - A refresh morphs `src` away, so the next open fetches the list again.
  - Before this change every row carried one form per playlist: the web Favorites page was 1.9 MB and took 4.4 s in production.
- **Paging.** Smart playlists page at 50, numbered on from the page before. Only Favorites ever needs a second page.

### YouTube Playlist Imports

`YoutubePlaylistImportService` fetches a playlist (YouTube Data API, or yt-dlp when the user has no API key) and hands each video to a filing:

- **Music** → `YoutubeMusicFiling`. `YoutubeTrackAttribution` credits the performer from the video's *own* metadata, strongest first: the "Provided to YouTube by" release note (`YoutubeReleaseNote`: artist, title, album, ℗ year), an "Artist - Title" video title, a full-album playlist title, then the video's own channel — never the playlist owner, whose channel name is how "Rock Collection" became an artist. The album is the note's album, the playlist for a full-album rip, else the artist's "Singles". A track and its album always share an artist.
- **Podcast** → `YoutubePodcastFiling`: the channel is the artist and the playlist is one album, refreshable with "Refresh from YouTube".

It returns a `YoutubeImport` (title, tracks in playlist order, playlist). `YoutubeAlbumImportService` adds the tracks to a library playlist: for music, one named after the YouTube playlist (found by name, so re-runs reuse it) unless `playlist_id` or `new_playlist_name` names another. `YoutubeImport#summary` is the reply of both `POST /api/v1/youtube_imports` and the MCP `import_youtube_playlist` tool; `album_id` is set only when every track landed in one album, and `missing_audio` is the list `bin/import_audio` pushes.

### Service Objects (app/services/)

- `JWTService` - Encode/decode JWT tokens
- `MetadataExtractor` - Parse audio file tags via WahWah (title, artist, album, year, genre, track_number, duration, bitrate, cover_art)
- `SearchService` - Text search across artists, albums, and tracks using LIKE patterns

### Background Jobs (app/jobs/)

Three Solid Queue queues isolate work by resource profile (configured in `config/queue.yml`):

- **conversion** (2 threads) — CPU-heavy ffmpeg work: `AudioConversionJob`, `VideoConversionJob`
- **imports** (2 threads) — long-running network downloads: `MediaDownloadJob`, `VideoDownloadJob`, `YoutubeImportJob`
- **default** (3 threads) — everything else: `MetadataExtractionJob`, `DownloadZipJob`, and other lightweight/quick jobs

When adding a new job, assign it to the appropriate queue via `queue_as` in the job class. Default is `:default` if omitted.

- **Solid Queue runs only on the job server.** `SOLID_QUEUE_IN_PUMA` is not set — the web server does not process jobs.
- **After deploying, restart the job server** if you changed job classes: `bin/kamal app stop -r job && bin/kamal app boot -r job`.
- **The production host is shared** with tendeuce (`tendeuce.com` and its `poker-ssh` game). The game container owns port 22, so sshd and Kamal use 23234 (`ssh.port` in `config/deploy.yml`). Both apps sit behind one kamal-proxy, so `bin/kamal proxy reboot` from either repo takes both sites down while it restarts.

## Routes

- Standard RESTful: artists, albums, tracks, playlists, favorites, play_histories
- `GET /music` - The Library: categories and Recently Added. `?tab=artists|albums|tracks|playlists|radio|internet_radio` answers 301 to that page, filters kept
- `GET /track_uploads/new`, `POST /track_uploads` - Multi-file track upload into an album (`album_id`, or `artist_id` + `album_title`)
- `GET /folders/:folder_id/uploads/new`, `POST /folders/:folder_id/uploads` - Multi-file video upload into a folder (optional `season_number`)
- `GET /folders/:folder_id/videos/new`, `POST /folders/:folder_id/videos` - Pick existing videos to move into a folder (`video_ids[]`)
- `PATCH`/`DELETE /videos/:video_id/folder` - Move one video into a folder (`folder_id`), or out of its folder
- `POST /albums/:id/create_playlist` - Create playlist from album
- `POST /playlists/:id/shuffle`, `POST /api/v1/playlists/:id/shuffle`, Subsonic `shufflePlaylist?id=` - Save a playlist in a new random order (`Playlist#shuffle!`)
- `POST /smart-playlists/:id/shuffle`, Subsonic `shufflePlaylist?id=all|podcasts|favorites` - Save a smart playlist's shuffle (`SmartPlaylistShuffle`)
- `GET /tracks/:id/stream` - Audio streaming endpoint
- `GET /tracks/:track_id/playlist_menu` - A track row's add-to-playlist menu, fetched when it opens
- `GET /search`, `GET /search/dropdown` - Search
- `GET /stats` - Music stats: library figures, and listening stats by Week / Month / Year / All Time (`range`)
- `GET /stats/videos` - Video library stats (`VideoLibraryStats`): ready videos by type, top-level collections, runtime, size, and charts by genre, decade and resolution (`VideoResolution`). A Music | Video switch (`stats/_switch`) sits at the top of both pages. Nothing records video watching yet, so there are no watching stats (card SYN-73)
- `/rest/*`, `/api/rest/*` - Subsonic-compatible API (37 endpoints)
- `/api/v1/*` - JWT-authenticated REST API
- `POST /api/v1/youtube_imports` - Synchronous playlist import (metadata only, no audio downloads); replies with `playlist_id`, `track_ids` and `missing_audio`
- `POST /api/v1/tracks/:id/audio` - Attach audio to an existing track (no-op if already attached)
- `GET /videos/:video_id/subtitles/:id` - A subtitle's WebVTT, for the video page's `<track>`; `POST`/`DELETE` add and remove from the edit page
- `POST /api/import/videos/:video_id/subtitles` - Add a subtitle file (base64) to a video
- `POST`/`DELETE /api/import/multipart_upload`, `POST .../parts`, `POST .../completion` - Upload a file over 5 GB in parts: start, sign one part's PUT, join, or throw away
- `/admin` - Madmin admin panel
- `/jobs` - Mission Control Jobs dashboard

## Local Audio Import (YouTube bot-check workaround)

The production server's datacenter IP is bot-checked by YouTube ("Sign in to confirm you're not a bot"), so `MediaDownloadJob` audio downloads fail there. Workaround: `bin/import_audio` runs yt-dlp on a local (residential-IP) machine, pushes files to prod via the API, and deletes them after each successful push.

```bash
export SYNTHWAVES_CLIENT_ID=bc_...    # create a key at /api_keys
export SYNTHWAVES_SECRET_KEY=...
bin/import_audio "<youtube playlist URL>" [--category C] [--playlist ID | --new-playlist NAME]
bin/import_audio --album 42 [--limit N]  # push audio for an existing album only
```

The CLI is idempotent — it only pushes the tracks the import reply lists in `missing_audio`, so re-running resumes after transient YouTube 403/429 failures (the re-import skips videos already imported and reuses the playlist it created). Known local dev gotcha: JWT API auth is broken in development unless development credentials contain `secret_key_base`.

## Local Video Import (large files)

The browser upload at `/videos/new` posts the whole file through Rails in one request, so a movie-sized file times out. `bin/import_video` uploads one local video file from the terminal instead, with the same API key as `bin/import_audio`:

```bash
bin/import_video ~/Movies/Heat.mkv [--title T]
bin/import_video s01e02.mkv --folder "The Wire" --season 1 --episode 2
bin/import_video Heat.mkv --type movie --year 1995 --genre action --genre crime
bin/import_video Shrek.mkv --animated --genre comedy
bin/import_video clip.webm --no-encode   # skip the local encode; the server converts
bin/import_video Heat.mkv --subtitle Heat.English.srt   # send these subtitles, not the ones found
bin/import_video Heat.mkv --no-subtitles
```

`--folder NAME` files the video in the one folder with that name, however deep it sits, and makes a top-level one when there is none (`Folder.find_or_create_named!`). A name several folders share ("Season 1" under two shows) is refused with each folder's path, and the video is not filed.

**It converts locally first.** The production server has 2 shared vCPUs, which also run tendeuce's poker apps. `VideoConversionJob` re-encodes any video that is not H.264 (`:full`, hours for a feature), converts surround or non-AAC sound to stereo AAC (`:transcode_audio`), and repackages H.264 + stereo AAC from another container as MP4 (`:remux`). Each conversion also uploads the whole file to storage again: The Odyssey (3 GB) took 516 s to be ready when the server converted its sound, against 148 s when the sound came converted. So the script probes the file with ffprobe, makes the job's own choice with the same method's exact ffmpeg arguments (`VideoImport::Conversion`), converts into a temporary MP4, uploads that and deletes it. An H.264, stereo AAC MP4 uploads as it is. Needs ffmpeg (`brew install ffmpeg`). `spec/lib/cli/video_import/server_agreement_spec.rb` runs the real `VideoConversionJob` on the script's output for each path, so changing the server's choice or settings without the script's fails a spec. One shape still converts on the server: an H.264 video with no sound, which the job sends down its audio path every time.

Then it asks `POST /api/import/direct_uploads` for a presigned URL, PUTs the file straight to object storage as one stream (Rails never sees the bytes, memory stays flat), and files it with `POST /api/import/videos`.

**A file over 5 GB goes up in parts.** Storage takes at most 5 GB in one PUT (Linode answers `EntityTooLarge`; `VideoImport::UploadLimit`), so `VideoImport::MultipartUpload` sends a larger one as an S3 multipart upload. `POST /api/import/multipart_upload` makes the blob and starts the upload (`MultipartDirectUpload`), and picks the part size (100 MiB, more when that would need over 10,000 parts). Each part is a stretch of the file read from disk (`VideoImport::FilePart`), sent to a URL the server signs just before it goes (`POST /api/import/multipart_upload/parts`). The URL signs the part's size and MD5, so storage refuses any other bytes (`BadDigest`). A part that fails goes again on a fresh URL, up to three tries, so a dropped connection costs one part, not the file. `POST /api/import/multipart_upload/completion` joins the parts and checks that storage holds the blob's whole size. One meter counts across the parts. When an upload stops, Ctrl-C included, the script has the server throw the parts away (`DELETE /api/import/multipart_upload`), since unfinished parts are billed and nothing lists them. Size never changes what is encoded: City of God (9.4 GB of H.264 with DTS 5.1) goes up as about 8 GB with only its sound converted. The server's Disk storage (development) takes no uploads in parts and answers 422.

**The server never downloads it either.** For the file it uploads, the script also reads the details the job would store (`Probe#details`, `VideoMetadataExtractor`'s fields) and makes the thumbnail with the job's exact command (`VideoImport::ReadyDetails`). It uploads the thumbnail the same way and files the video with both. When the details say the job would keep the file as it is (`VideoConversionStrategy`, which the job and the endpoint share), `PreparedVideo` files it `ready` with them and no job runs (`Video#convert_video` skips a ready video). A video's file is also never handed to ActiveStorage's analyzer (`has_one_attached :file, analyze: :lazily`), which would otherwise download the whole file once more for every upload, browser uploads included, to read metadata nothing uses. The video plays as soon as the script prints `Filed`. `ready_details_agreement_spec.rb` makes the details and thumbnail on both sides from the same file and expects them equal, byte for byte. `--no-encode`, a file the job would still convert (an H.264 video with no sound) and a thumbnail that fails all leave both to the job, as before. Each API call fetches a fresh JWT, so an upload longer than the token's hour still files. The source file is never deleted or changed. It shows under Watch → Videos once `ready`.

**Subtitles go up after the video.** Before uploading, the script lists the `.srt`/`.vtt` files that came with the video (`VideoImport::SubtitleFiles`): those in `Subs/` beside it or `Subs/<video name>/`, then those beside it named after it (`Heat.en.srt`). It looks beside the original file, never the temp encode, and sends a byte-identical file once. Once the video is filed, `VideoImport::SubtitleUpload` posts each to `POST /api/import/videos/:id/subtitles`. A refused file does not stop the rest; the script names it, points at the video's edit page, and exits 1.

- The code is stdlib-only, in `lib/cli/video_import/`, which `autoload_lib` ignores so Rails never loads it.
- A file of 5 GB or less still goes up in one PUT, which has no resume: a dropped connection restarts it from zero.
- `rake videos:push` (`lib/tasks/push_videos.rake`) is the older bulk path: it reads `credentials.remote`, walks a folder, re-encodes locally and **deletes each source file after upload**.

### A whole folder: `bin/import_videos`

```bash
bin/import_videos ~/Movies --dry-run   # what it would upload, and why it skips the rest
bin/import_videos ~/Movies
bin/import_videos ~/Movies/Comedy --genre comedy   # every video in the run gets the genre
bin/import_videos ~/TV/South\ Park --type tv
```

It runs the same upload as `bin/import_video`, in-process, once per video file under the folder (mkv, mp4, m4v, mov, avi, webm; `VideoImport::FolderScan`), sorted by path, and carries on past a failure. It ends with an Uploaded / Skipped / Failed summary and exits 1 when anything failed. `VideoImport::FolderImport` is the loop.

- **Type, genre and Animated for the whole run:** `--type movie|tv`, `--genre NAME` (repeatable) and `--animated` go with every video it files (`VideoImport::FiledAs`). Without `--type`, the server files a numbered episode as tv and anything else as a movie. The server reads each video's year from its file name.
- **Seasons and episodes come from file names** (`VideoImport::EpisodeNumber`): `S01E02`, `s01.e02`, `S01 E02`, `S01_E02` or `2x05` goes up as that season and episode, so the server files it as tv, and the dry run names them. It reads both numbers or neither, since a lone number (`12.Angry.Men`) is too often part of a title, and `2x05` counts only as a word of its own with a two-digit episode, so a picture size (`1920x1080`) or an aspect ratio (`16x9`, `4x3`) is no episode. The title and the upload log keep the whole name, marker included, and the episode goes up loose, in no collection.
- **Titles come from file names** (`VideoImport::VideoTitle`). The title is the words before the release year, or before the first quality tag when there is no year (`Dazed.and.Confused.1993.1080p.BluRay.x264-GalaxyRG.mkv` → "Dazed and Confused"). The last year before the tags counts, so `Blade.Runner.2049.2017` keeps 2049. Trailing edition words (EXTENDED, UNRATED, REMASTERED…) are dropped and the words title-cased. A file name cannot carry an apostrophe or a colon, so fixes go in `FOLDER/synthwaves-titles.txt`, one `Theres Something About Mary = There's Something About Mary` per line (`VideoImport::TitleFixes`). A line without `=` stops the run and names the line.
- **A rerun never uploads a title twice.** Each video the server files goes into `FOLDER/synthwaves-uploaded.log` (`title<TAB>video N<TAB>time`, `VideoImport::UploadLog`) before its subtitles are sent, and titles in the log are skipped. The log knows only what this tool filed. A video uploaded another way needs a line added by hand, or it goes up again.
- **Unfinished downloads are skipped** (`VideoImport::UnfinishedDownload`): a `.part` file beside the video, or a file another program has open to write (`lsof`). Rerun once they finish.
- **Sample clips are skipped** (`VideoImport::SampleClip`): a file whose name ends with the word "sample" (`Heat.1995.1080p-GRP-Sample.mkv`, `heat-grp.sample.mkv`). A sample takes the release's title, so before this rule a sample that sorted first went up as the movie and the log then skipped the real file (Sword of the Stranger, video 1397). This check runs before the log lookup.
- **A folder it may not read is skipped, by name** (`VideoImport::FolderScan`): `Skipping the folder ~/Movies/TV: it can't be read (Operation not permitted)`. macOS keeps `~/Movies/TV`, the TV app's library, from a terminal that has not been given access to it. Hidden files are left out and links to folders are not followed.
- **Subtitles:** the files beside the video, as `bin/import_video` finds them. When there are none, `VideoImport::EmbeddedSubtitles` writes the text tracks inside the file (an MKV's subrip) to temporary `.srt` files named for `SubtitleFilename` (`eng.srt`, `SDH.eng.srt`, and `2_eng.srt` for a repeat, which the server labels "English 2"; `subtitle_names_agreement_spec.rb` runs the real `SubtitleImport` on them) and sends those. Image subtitles (Blu-ray PGS) can't become text, so they are left out.
- On macOS it keeps the Mac awake with `caffeinate` while it runs.

## Git Workflow

Branch protection is enabled on `main` — direct pushes are not allowed. All changes must go through a pull request.

1. Create a feature branch from `main`
2. Commit changes to the branch
3. Push the branch and open a PR
4. CI must pass (tests, lint, security scans)
5. Merge via PR

## Testing

RSpec with FactoryBot, shoulda-matchers, and webmock. Test directories mirror app structure: `spec/{models,requests,services,jobs,components,helpers,factories}/`.
