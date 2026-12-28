import { raw } from "hono/html";
import type { Child } from "hono/jsx";

const SOURCE = "https://github.com/lbpdevcodes/synthwaves";
const HOSTING = `${SOURCE}#host-your-own`;
const DESKTOP_SOURCE = "https://github.com/lbpdevcodes/synthwaves-desktop";
const TITLE = "synthwaves.fm: stream the music and videos you own";
const SUMMARY =
  "An open-source library for your own music and videos, with apps for Mac, Windows, Linux and the browser.";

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
          <Code />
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

// Only the wordmark, one line and the buttons sit on the picture, at its foot, so the sun and the city stay clear.
const Hero = () => (
  <header class="hero">
    <img src="/landing/skyline.webp" alt="" width="1408" height="768" fetchpriority="high" />
    <a class="sign-in" href="/session/new">
      Sign in
    </a>
    <h1>synthwaves.fm</h1>
    <p>Stream the music and videos you own.</p>
    <div class="actions">
      <a class="button main" href="/download">
        Download the app
      </a>
      <a class="button" href={HOSTING}>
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
      <a href={HOSTING}>Host your own</a> first, then download an app.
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
      <a class="button main" href={HOSTING}>
        Read the steps
      </a>
    </div>
  </Part>
);

const REPOSITORIES = [
  { name: "Server", holds: "The library itself, its web app and the import commands.", link: SOURCE },
  { name: "Desktop app", holds: "The app for Mac, Windows and Linux.", link: DESKTOP_SOURCE },
];

const Code = () => (
  <Part title="See the code">
    <ul>
      {REPOSITORIES.map(({ name, holds, link }) => (
        <li>
          <h3>{name}</h3>
          <p>{holds}</p>
          <a class="button" href={link} aria-label={`${name} on GitHub`}>
            GitHub
          </a>
        </li>
      ))}
    </ul>
  </Part>
);
