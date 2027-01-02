import { NEW_TAB, SitePage, SOURCE } from "./site-page";

const TITLE = "Privacy at synthwaves.fm";
const SUMMARY = "What synthwaves.fm and its apps keep, where it goes, and for how long.";

// Each line is something the server or an app really does. Change it when they change.
export const PrivacyPage = ({ origin }: { origin: string }) => (
  <SitePage origin={origin} path="/privacy" title={TITLE} summary={SUMMARY}>
    <main class="policy">
      <a class="home" href="/">
        <img src="/landing/icon.svg" alt="" width="36" height="36" />
        synthwaves.fm
      </a>
      <h1>Privacy</h1>
      <p class="quiet">Last updated January 2, 2027</p>

      <h2>The short version</h2>
      <p>
        There are no ads, no analytics and no tracking, on this site or in the apps. Nothing about you is sold, or
        shared with advertisers.
      </p>
      <p>
        The apps for iPhone, iPad, Apple Watch, Mac, Windows and Linux keep your library on the server you sign in to.
        synthwaves is self-hosted: to have an account, you host your own. Your library is then on your server, never
        comes to synthwaves.fm, and is yours to delete. If someone else hosts it for you, ask them how they look after
        it.
      </p>

      <h2>What synthwaves.fm keeps</h2>
      <p>
        synthwaves.fm doesn't take sign-ups, and reading this site needs no account. It is a library of its own, and
        this is what it keeps for whoever signs in to it.
      </p>
      <ul>
        <li>Your email address, and your password in a form that can't be read back.</li>
        <li>
          A separate password for Subsonic players and our own apps. Subsonic needs the real one, so it is kept as it
          is. Don't use it anywhere else.
        </li>
        <li>Your music, videos, covers and playlists.</li>
        <li>
          What you mark as a favorite, what you play and when, where you stopped in a video, and the queue and song you
          were last on, and on which device, so that another of your devices can go on with them.
        </li>
        <li>The internet address and browser of each sign-in, and the address an API key was last used from.</li>
      </ul>
      <p>It is used to run your library, and to keep other people out of it. Nothing else.</p>

      <h2>What stays on your device</h2>
      <ul>
        <li>Your sign-in, in the system's own password store.</li>
        <li>Songs you download, until you remove them.</li>
        <li>In a browser, the cookies that keep you signed in, and your queue and settings.</li>
      </ul>

      <h2>Other services</h2>
      <ul>
        <li>Cloudflare runs the server and stores the files. It also keeps short-lived logs of requests.</li>
        <li>
          MusicBrainz and Apple Music are asked about a song by its title and artist, to fill in its details. They
          aren't told who you are.
        </li>
        <li>YouTube is asked about a video or playlist, only when you import one.</li>
        <li>Google Fonts sends this site's lettering to your browser, so Google sees your internet address.</li>
        <li>GitHub hosts the desktop app. The app asks it for updates, so GitHub sees your internet address.</li>
      </ul>

      <h2>How long it is kept</h2>
      <p>
        Until it is deleted. Signing out removes the record of that sign-in. What is deleted can stay in backups for up
        to 30 days.
      </p>

      <h2>Children</h2>
      <p>synthwaves.fm isn't meant for children under 13, and doesn't knowingly keep anything about them.</p>

      <h2>Questions</h2>
      <p>
        <a {...NEW_TAB} href={`${SOURCE}/issues`}>
          Open an issue on GitHub
        </a>
        . Issues are public, so leave out anything private.
      </p>
    </main>
  </SitePage>
);
