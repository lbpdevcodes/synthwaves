# Web pages and sign-in

**Web** (`src/web/`, mounted at `/`): what the apps open in a web view, and
what the [React app](react-app.md) reads.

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
