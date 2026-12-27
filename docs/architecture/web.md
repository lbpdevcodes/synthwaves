# Web pages and sign-in

**Web** (`src/web/`, mounted at `/`): setup, sign-in, settings, the
downloads, and what the [React app](react-app.md) reads.

- `/session/new` is a plain login page (Hono JSX, `pages.tsx`), an HTML form with
  no script. The `assets` binding serves `public/` before the Worker.
- `/setup` (`setup.tsx`) makes a new library's one account, for whoever has the
  `SETUP_CODE` secret, and signs it in. The sign-in page leads there while no
  account exists. Once one does, setup only leads to the sign-in page.
- Signing in (`POST /session`, 10 tries per address in 3 minutes, the form's
  Origin checked) adds a `sessions` row and sets a `session_id` cookie signed
  with `SECRET_KEY_BASE`. It lasts 400 days, a browser's limit, where Rails'
  `permanent` says 20 years.
- `/api/v1/native/credentials` trades that cookie for the Subsonic credentials. The
  desktop app makes its editing token from them, with `auth/native_token`.
- `/settings` (`settings.tsx`, `settings-page.tsx`) is the account's own page, as
  plain forms: what a Subsonic app needs to connect, API keys, the password, and
  Sign out. A new key's secret is in the answer to the form that made it, and
  nowhere after. Changing the password ends every other session. `/profile`
  leads there.
- `/up` answers 200, for a client to check before it connects.
- The desktop app's builds (`downloads.ts`), from the private R2 bucket
  `synthwaves-releases` (the `RELEASES` binding): `/download/mac`,
  `/download/windows` and `/download/linux`, with `/download` the Mac's. They read
  `synthwaves.fm.dmg`, `.exe` and `.AppImage` under `desktop/`. A new build is an
  upload there, with `npx cf r2 objects`; it needs no deploy.
- **Plain HTTP goes to HTTPS, on every path** (`force-ssl.ts`, Rails'
  `force_ssl`). GET and HEAD get a 301 and other methods a 308, and every
  HTTPS answer the Worker makes carries HSTS (two years, subdomains
  included).
  - Loopback hosts are left alone, for tests and `wrangler dev`.
  - Files `public/` serves are answered before the Worker runs, so they get
    neither the redirect nor HSTS.
  - Rails' exemption for `/up` isn't ported: only kamal-proxy's health check
    used it.
