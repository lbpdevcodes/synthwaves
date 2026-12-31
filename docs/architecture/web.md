# Web pages and sign-in

**Web** (`src/web/`, mounted at `/`): setup, sign-in, settings, the
downloads, and what the [React app](react-app.md) reads.

- `/` is the React app, or sign-in for a visitor who isn't signed in. A site that sets `LANDING_PAGE` to
  `on` shows that visitor the landing page instead (`landing-page.tsx`, its styles and pictures in
  `public/landing/`). It is for synthwaves.fm, so it is off unless set. `desktop.webp` is a picture of the
  desktop app with its pretend library: never use a real one's.
  - "Docs", in the bar at its top, leads to the guides for a library's owner (`docs/guides/`), on GitHub.
  - Its "Host your own" part shows a prompt for a visitor's coding agent, and `copy-prompt.js`, the page's
    only script, copies it. The prompt sends the agent to the README's terminal steps, so change those
    there. It uses `cf`, Cloudflare's CLI, to look over the account, and Wrangler to deploy, since `cf`
    doesn't read `wrangler.jsonc`.
- `/privacy` (`privacy-page.tsx`) is synthwaves.fm's own policy, on a site with a landing page. The iPhone
  app's App Store listing links to it. When what the server keeps or sends changes, change it too.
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
- `/download` (`downloads.ts`), and each platform's address under it, leads to the
  desktop app's latest release on GitHub. One build works with any library.
- **Plain HTTP goes to HTTPS, on every path** (`force-ssl.ts`, Rails'
  `force_ssl`). GET and HEAD get a 301 and other methods a 308, and every
  HTTPS answer the Worker makes carries HSTS (two years, subdomains
  included).
  - Loopback hosts are left alone, for tests and `wrangler dev`.
  - Files `public/` serves are answered before the Worker runs, so they get
    neither the redirect nor HSTS.
  - Rails' exemption for `/up` isn't ported: only kamal-proxy's health check
    used it.
