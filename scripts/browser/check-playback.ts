// Plays a playlist in a headless browser, as a listener would, and says what worked. It records the plays it makes:
//
//   SYNTHWAVES_EMAIL=... SYNTHWAVES_PASSWORD=... node scripts/browser/check-playback.ts \
//     --origin https://synthwaves.fm --playlist 2 [--width 800]
//
// The playlist needs two tracks with audio, the first short enough to play to its end in a minute or
// seek near it. It checks:
// - signing in at / comes back to Home, and tapping Play plays;
// - the first track's end starts the second;
// - a reload restores the queue paused, fetching nothing until Play;
// - the lock screen's next and previous reach the player;
// - the player bar's controls fit the width.
// Locally, storage refuses the dev keys, so --stand-in key=file.mp3 (repeatable) answers storage's host
// with local files by blob key, or "*" for any; the Worker's own signing and redirect stay real.
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { Browser } from "./cdp.ts";
import { credentials, signIn } from "./sign-in.ts";

const { values } = parseArgs({
  options: {
    origin: { type: "string", default: "http://localhost:8787" },
    playlist: { type: "string" },
    width: { type: "string", default: "800" },
    "stand-in": { type: "string", multiple: true, default: [] },
  },
});
credentials();
if (!values.playlist) {
  console.error("Pass --playlist <id>.");
  process.exit(2);
}
const origin = values.origin;
const audio = `document.querySelector("audio")`;
const browser = await Browser.start();
let failed = false;

async function check(name: string, step: () => Promise<string | void>) {
  try {
    const detail = await step();
    console.log(`ok    ${name}${detail ? `: ${detail}` : ""}`);
  } catch (error) {
    failed = true;
    console.log(`FAIL  ${name}: ${(error as Error).message}`);
  }
}

const storageRequests: string[] = [];
const standIns = new Map(
  values["stand-in"].map((pair) => {
    const [key, file] = pair.split("=");
    return [key!, readFileSync(file!)] as const;
  }),
);
if (standIns.size) {
  browser.on("Fetch.requestPaused", (params) => {
    const request = params.request as { url: string; headers: Record<string, string> };
    const key = new URL(request.url).pathname.split("/").at(-1)!;
    storageRequests.push(key);
    const body = standIns.get(key) ?? standIns.get("*");
    // In ranges, as storage answers: without them a jump along the track starts it over.
    const [from = 0, to] = (/bytes=(\d+)-(\d*)/.exec(request.headers.Range ?? "")?.slice(1) ?? []).map(Number);
    const end = to || (body?.length ?? 0) - 1;
    void browser.send("Fetch.fulfillRequest", {
      requestId: params.requestId,
      responseCode: body ? 206 : 404,
      responseHeaders: [
        { name: "Content-Type", value: "audio/mpeg" },
        { name: "Accept-Ranges", value: "bytes" },
        { name: "Content-Range", value: `bytes ${from}-${end}/${body?.length ?? 0}` },
      ],
      body: (body?.subarray(from, end + 1) ?? Buffer.alloc(0)).toString("base64"),
    });
  });
  // Storage's hosts: Linode, and R2 (SYN-177).
  await browser.send("Fetch.enable", {
    patterns: [{ urlPattern: "*linodeobjects.com*" }, { urlPattern: "*r2.cloudflarestorage.com*" }],
  });
}
// Keeps the handlers the app gives the lock screen, so the run can press them.
await browser.send("Page.addScriptToEvaluateOnNewDocument", {
  source: `window.__actions = {}; const set = navigator.mediaSession.setActionHandler.bind(navigator.mediaSession); navigator.mediaSession.setActionHandler = (a, h) => { window.__actions[a] = h; return set(a, h); };`,
});
await browser.size(Number(values.width), 700);

try {
  await check("signing in at / comes back to Home", () => signIn(browser, origin));

  await check("tapping Play plays the first track", async () => {
    await browser.go(`${origin}/playlists/${values.playlist}`);
    await browser.waitFor(`document.querySelectorAll("main [role=listitem]").length > 1`);
    await browser.click(`[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Play")`);
    await browser.waitFor(`!${audio}.paused && ${audio}.currentTime > 1`, 30_000);
  });

  await check("the first track's end starts the next", async () => {
    const first = await browser.eval<string>(`${audio}.src`);
    await browser.eval(`(() => { ${audio}.currentTime = ${audio}.duration - 2; return true })()`);
    await browser.waitFor(
      `${audio}.src !== ${JSON.stringify(first)} && !${audio}.paused && ${audio}.currentTime > 0.5`,
      30_000,
    );
  });

  await check("a reload restores the queue paused, fetching nothing until Play", async () => {
    await browser.click(`document.querySelector("[aria-label='Pause']")`);
    const before = storageRequests.length;
    await browser.go(`${origin}/playlists/${values.playlist}`);
    await browser.waitFor(
      `document.querySelectorAll("main [role=listitem]").length > 1 && document.querySelector("[aria-label='Player']")`,
    );
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const state = await browser.eval<{ paused: boolean; readyState: number }>(
      `({ paused: ${audio}.paused, readyState: ${audio}.readyState })`,
    );
    if (!state.paused || state.readyState !== 0 || storageRequests.length !== before)
      throw new Error(JSON.stringify({ ...state, storageRequests: storageRequests.length - before }));
    await browser.click(`document.querySelector("[aria-label='Play']")`);
    await browser.waitFor(`!${audio}.paused && ${audio}.currentTime > 0.5`, 30_000);
  });

  await check("the lock screen's previous and next reach the player", async () => {
    const at = await browser.eval<string>(`${audio}.src`);
    await browser.eval(`(window.__actions.previoustrack({ action: "previoustrack" }), true)`);
    await browser.waitFor(`${audio}.src !== ${JSON.stringify(at)}`);
    await browser.eval(`(window.__actions.nexttrack({ action: "nexttrack" }), true)`);
    await browser.waitFor(`${audio}.src === ${JSON.stringify(at)} && !${audio}.paused`);
    return `now "${await browser.eval<string>(`navigator.mediaSession.metadata?.title`)}"`;
  });

  await check(`the player bar's controls fit ${values.width} px`, async () => {
    const fits = await browser.eval<boolean>(`(() => {
      const bar = document.querySelector("[aria-label='Player']");
      const buttons = [...bar.querySelectorAll("button")].map((b) => b.getBoundingClientRect());
      const title = bar.querySelector("[data-player-title]").getBoundingClientRect();
      return buttons.every((r) => r.left >= 0 && r.right <= innerWidth && r.width >= 64) && title.right <= Math.min(...buttons.map((r) => r.left));
    })()`);
    if (!fits) throw new Error("a control is cut off, or the title runs under one");
  });

  if (browser.exceptions.length) {
    failed = true;
    console.log(`FAIL  the page threw: ${browser.exceptions.join("; ")}`);
  }
} finally {
  browser.close();
}
process.exit(failed ? 1 : 0);
