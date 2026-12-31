import { raw } from "hono/html";
import type { Child } from "hono/jsx";

const SOURCE = "https://github.com/lbpdevcodes/synthwaves";
const HOSTING = `${SOURCE}#host-your-own`;
const DOCS = `${SOURCE}/blob/main/docs/guides/README.md`;
const DESKTOP_SOURCE = "https://github.com/lbpdevcodes/synthwaves-desktop";
const NEW_TAB = { target: "_blank", rel: "noopener" };
const TITLE = "synthwaves.fm: stream the music and videos you own";
const SUMMARY =
  "An open-source library for your own music and videos, with apps for Mac, Windows, Linux and the browser.";

// What a visitor gives their coding agent. The steps themselves are in the README, so that they are kept in one place.
const AGENT_PROMPT = `Help me host my own synthwaves library on my Cloudflare account. The code is at ${SOURCE}

1. Get Cloudflare's CLI, cf, ready. If "cf --version" doesn't work, install it with "npm install --global cf". It needs Node, and this project needs Node 26. If I'm not signed in, run "cf auth login" and let me approve it in my browser. If I don't have a Cloudflare account, help me make one first.
2. Use cf to see which accounts I have, and ask me which to use if there are several. Stop and tell me if it already has a Worker named synthwaves-api.
3. Check that the account has the Workers Paid plan and R2 turned on. Tell me what costs money, and let me buy or turn on anything myself.
4. Clone the code and follow "From a terminal", under "Host your own" in its README.md. The deploy uses Wrangler, which signs in separately from cf: run "npx wrangler login" in the project and let me approve that too, for the same account.
5. When it's deployed, give me the address of its /setup page and the setup code from the end of the output. I'll make the account and password myself.
6. Check that /up on the site's address answers, and tell me how to update the site later.

Don't commit secrets or account details, and don't change my DNS without asking me.`;

// What synthwaves is and where to get it, for a visitor who isn't signed in. Its styles and pictures are in
// public/landing/. It is on every visitor's first screen, the car's too, so Sign in stays easy to touch.
export const LandingPage = ({ origin }: { origin: string }) => (
  <>
    {raw("<!DOCTYPE html>")}
    <html lang="en">
      <Head origin={origin} />
      <body>
        <Hero />
        <main>
          <Pitch />
          <Features />
          <Apps />
          <Hosting />
        </main>
        <footer>
          <p>synthwaves.fm is open source, under the MIT license.</p>
        </footer>
      </body>
    </html>
  </>
);

const Head = ({ origin }: { origin: string }) => (
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="theme-color" content="#0a0a1a" />
    <title>{TITLE}</title>
    <meta name="description" content={SUMMARY} />
    <meta property="og:title" content={TITLE} />
    <meta property="og:description" content={SUMMARY} />
    <meta property="og:image" content={`${origin}/landing/card.jpg`} />
    <meta property="og:url" content={`${origin}/`} />
    <meta name="twitter:card" content="summary_large_image" />
    <link rel="icon" href="/landing/icon.svg" type="image/svg+xml" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="" />
    <link
      rel="stylesheet"
      href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600;800&family=Figtree:wght@400;600&display=swap"
    />
    <link rel="stylesheet" href="/landing/landing.css" />
  </head>
);

const GitHubMark = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
    <path d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z" />
  </svg>
);

// Below the bar, only the wordmark, one line and the buttons sit on the picture, at its foot, so the sun and the city stay clear.
const Hero = () => (
  <header class="hero">
    <img src="/landing/skyline.webp" alt="" width="1408" height="768" fetchpriority="high" />
    <nav aria-label="Site">
      <a {...NEW_TAB} href={SOURCE} aria-label="Server on GitHub">
        <GitHubMark />
        Server
      </a>
      <a {...NEW_TAB} href={DESKTOP_SOURCE} aria-label="Desktop app on GitHub">
        <GitHubMark />
        Desktop app
      </a>
      <a {...NEW_TAB} href={DOCS}>
        Docs
      </a>
      <a href="/session/new">Sign in</a>
    </nav>
    <h1>synthwaves.fm</h1>
    <p>Stream the music and videos you own.</p>
    <div class="actions">
      <a class="button main" href="/download">
        Download the app
      </a>
      <a {...NEW_TAB} class="button" href={HOSTING}>
        Host your own
      </a>
    </div>
  </header>
);

const Pitch = () => (
  <section class="pitch">
    <p>
      synthwaves is an open-source home for a music and video collection. Your files sit in a library you run, and the
      apps play them on your computer, your phone and in your car.
    </p>
    <p class="quiet">
      The apps need a library to connect to, and synthwaves.fm doesn't take sign-ups.{" "}
      <a {...NEW_TAB} href={HOSTING}>
        Host your own
      </a>{" "}
      first, then download an app.
    </p>
    <img
      src="/landing/desktop.webp"
      alt="The desktop app showing a grid of albums, with a song playing in the bar along the bottom."
      width="2400"
      height="1500"
      loading="lazy"
    />
  </section>
);

const Part = ({ title, children }: { title: string; children: Child }) => (
  <section class="part">
    <h2>{title}</h2>
    {children}
  </section>
);

const FEATURES = [
  [
    "Music",
    "Songs, albums, artists and playlists, with shuffle, repeat and favorites. Details fill in from MusicBrainz.",
  ],
  ["Videos", "Movies and series, with subtitles. Each one picks up where you stopped."],
  ["Offline", "Keep songs on your computer, and play them without a connection."],
  ["In the car", "The web app has controls big enough for a car's touch screen."],
  [
    "Bring your files",
    "Upload music from the desktop app, or send whole folders of music and video from the command line.",
  ],
  ["Open to other tools", "Subsonic players can connect, and so can your own scripts and AI assistants."],
] as const;

const Features = () => (
  <Part title="What it does">
    <dl>
      {FEATURES.map(([name, words]) => (
        <div>
          <dt>{name}</dt>
          <dd>{words}</dd>
        </div>
      ))}
    </dl>
  </Part>
);

const APPS = [
  { name: "Mac", needs: "macOS 13.3 or later", link: "/download/mac" },
  {
    name: "Windows",
    needs: "Not tested yet. Windows will warn that the installer is unsigned.",
    link: "/download/windows",
  },
  { name: "Linux", needs: "AppImage, .deb or .rpm. Not tested yet.", link: "/download/linux" },
];

const Apps = () => (
  <Part title="Get the apps">
    <div>
      <ul>
        {APPS.map(({ name, needs, link }) => (
          <li>
            <h3>{name}</h3>
            <p>{needs}</p>
            <a class="button" href={link} aria-label={`Download for ${name}`}>
              Download
            </a>
          </li>
        ))}
      </ul>
      <p class="quiet">On a phone or anywhere else, open your library's address in a browser.</p>
    </div>
  </Part>
);

const Hosting = () => (
  <Part title="Host your own">
    <div>
      <ol>
        <li>Fork the project on GitHub.</li>
        <li>Connect your fork to Cloudflare, which builds your library.</li>
        <li>Make your account, then sign in from any app.</li>
      </ol>
      <p class="quiet">The software is free. Expect to need Cloudflare's paid Workers plan to run it.</p>
      <a {...NEW_TAB} class="button main" href={HOSTING}>
        Read the steps
      </a>
      <AgentPrompt />
    </div>
  </Part>
);

const AgentPrompt = () => (
  <div class="agent">
    <h3>Or have your coding agent do it</h3>
    <p class="quiet">Give it this prompt. It asks you to sign in, and leaves anything that costs money to you.</p>
    <pre id="agent-prompt">{AGENT_PROMPT}</pre>
    <button id="copy-prompt" type="button" class="button main" hidden>
      Copy the prompt
    </button>
    <p id="copy-status" class="quiet" role="status"></p>
    <script type="module" src="/landing/copy-prompt.js" />
  </div>
);
