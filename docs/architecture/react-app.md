# The React app

**The React app** (`web/`, Phase 5): the whole library, for the car's touch screen first (SYN-188). Home,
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
  signing in lands back there. A sign-in with nowhere to return lands on Home.
- **Never** put an `index.html` at the root of `public/`, and never use
  the assets' SPA fallback: either would answer `/` and other navigations
  before the Worker.
- **Its data** comes from `/web/*` (`src/web/library.ts`), with the
  session cookie. `/api/v1` stays Rails' word for word, and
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
  - `GET` and `PUT /web/playback`, and `/web/playback/live`: what plays on any device ([connect.md](connect.md)).
  - `POST /web/plays`: records a play, as `PlayHistoriesController#create`
    does.
  - `GET /web/videos`: what to continue, the folders and the movies. A folder with `tv` videos is a
    show, any other a collection. `GET /web/shows/:id` answers either, in order.
    Each movie says its genres and when it was added, and each folder its genres and how many of its
    videos were finished, for the desktop app's filters.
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
