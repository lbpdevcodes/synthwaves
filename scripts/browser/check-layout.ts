// Opens every screen in a headless browser at the car's size, a wide screen's and a phone's, and checks
// what a finger needs:
//
//   SYNTHWAVES_EMAIL=... SYNTHWAVES_PASSWORD=... node scripts/browser/check-layout.ts \
//     --origin https://synthwaves.fm [--shots <folder>]
//
// - every button and link is at least 64 px each way (a phone's tabs share its width);
// - no two overlap, but a tile's play button on its own tile;
// - a song's row is at least 72 px tall, and text 18 px (a phone's tabs are smaller);
// - nothing runs off the side, and a full screen fits its height.
// It fills the player with a song, so the bar is there to check. It plays nothing and changes nothing: a
// video's file is held back, which leaves its player waiting with the controls up. --shots keeps a picture of each screen.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { Browser } from "./cdp.ts";
import { signIn } from "./sign-in.ts";

const { values } = parseArgs({
  options: { origin: { type: "string", default: "http://localhost:8787" }, shots: { type: "string" } },
});
const SIZES = [
  { name: "car", width: 800, height: 600 },
  { name: "wide", width: 1200, height: 720 },
  { name: "phone", width: 390, height: 844 },
];

// What is wrong with the page as it stands, in words. Runs in the browser.
const PROBLEMS = `(() => {
  const name = (e) => (e.getAttribute("aria-label") || e.textContent).trim().slice(0, 40);
  const foot = document.querySelector(".fixed.bottom-0");
  const full = document.querySelector("main.fixed");
  const phoneTab = (e) => innerWidth < 640 && e.closest("nav");
  const targets = [...document.querySelectorAll("a, button, input")]
    .filter((e) => !e.closest("dialog:not([open])") && e.checkVisibility() && !/^(Hide|Show) controls$/.test(name(e)))
    .map((e) => ({ e, r: e.getBoundingClientRect(), fixed: !!e.closest(".fixed") }))
    .filter(({ r }) => r.bottom > 0 && r.top < innerHeight);
  const problems = [];
  if (foot && !foot.querySelector("[aria-label='Player']")) problems.push("the player bar is missing");
  for (const row of document.querySelectorAll("[role=listitem]"))
    if (row.offsetHeight < 72) problems.push(name(row) + " is a row " + row.offsetHeight + " tall");
  for (const e of document.querySelectorAll("main *, .fixed *")) {
    const own = [...e.childNodes].some((node) => node.nodeType === 3 && node.data.trim());
    const size = parseFloat(getComputedStyle(e).fontSize);
    if (own && size < 18 && e.checkVisibility() && !phoneTab(e)) problems.push(name(e) + " is text of " + size + " px");
  }
  if (document.documentElement.scrollWidth > innerWidth) problems.push("the page is wider than the screen");
  for (const { e, r } of targets) {
    if (r.left < -0.5 || r.right > innerWidth + 0.5) problems.push(name(e) + " runs off the side");
    if (full && (r.top < -0.5 || r.bottom > innerHeight + 0.5)) problems.push(name(e) + " runs off the height");
    const least = phoneTab(e) ? innerWidth / document.querySelectorAll("nav a").length : 64;
    if (r.width < least - 0.5 || r.height < 63.5) problems.push(name(e) + " is " + Math.round(r.width) + " by " + Math.round(r.height));
  }
  for (const [i, a] of targets.entries())
    for (const b of targets.slice(i + 1)) {
      const wide = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
      const tall = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      const ownTile = a.e.parentElement.contains(b.e) && name(b.e).startsWith("Play ");
      const under = a.fixed !== b.fixed && foot?.contains(a.fixed ? a.e : b.e);
      if (wide > 1 && tall > 1 && !ownTile && !under) problems.push(name(a.e) + " overlaps " + name(b.e));
    }
  return problems;
})()`;

const browser = await Browser.start();
let failed = false;

const firstLink = (prefix: string) =>
  browser.eval<string | null>(`document.querySelector("main a[href^='${prefix}']")?.getAttribute("href") ?? null`);
const open = async (path: string) => {
  await browser.go(values.origin + path);
  await browser.waitFor(
    `document.querySelector("main") && !document.querySelector("main").textContent.includes("Loading ")`,
  );
  await new Promise((resolve) => setTimeout(resolve, 250));
};

try {
  await browser.size(SIZES[0]!.width, SIZES[0]!.height);
  await signIn(browser, values.origin);
  await browser.send("Fetch.enable", { patterns: [{ urlPattern: "*/web/videos/*/file" }] });
  const queued = await browser.eval<boolean>(`fetch("/web/shuffle").then((r) => r.json()).then(({ songs }) => {
    localStorage.setItem("synthwaves.queue", JSON.stringify({ tracks: songs.slice(0, 5), index: 0 }));
    return songs.length > 0;
  })`);
  if (!queued) throw new Error("the library has no song to fill the player with");
  // One of each kind of thing, found as a visitor would.
  const details: string[] = [];
  for (const [list, prefix] of [
    ["/playlists", "/playlists/"],
    ["/artists", "/artists/"],
    ["/albums", "/albums/"],
  ] as const) {
    await open(list);
    const link = await firstLink(prefix);
    if (link) details.push(link);
  }
  // The show with the most episodes has the most seasons to choose from.
  const show = await browser.eval<number | null>(`fetch("/web/videos").then((r) => r.json()).then(({ folders }) =>
    folders.toSorted((a, b) => b.videos_count - a.videos_count)[0]?.id ?? null)`);
  if (show) {
    details.push(`/shows/${show}`);
    await open(`/shows/${show}`);
    const video = await firstLink("/videos/");
    if (video) details.push(video);
  }
  const pages = ["/", "/playlists", "/artists", "/albums", "/videos", "/search?q=love", "/now-playing", ...details];

  for (const { name, width, height } of SIZES) {
    await browser.size(width, height);
    for (const page of pages) {
      await open(page);
      const problems = await browser.eval<string[]>(PROBLEMS);
      failed ||= problems.length > 0;
      console.log(
        `${problems.length ? "FAIL " : "ok   "} ${name} ${page}${problems.map((p) => `\n        ${p}`).join("")}`,
      );
      if (values.shots) {
        mkdirSync(values.shots, { recursive: true });
        const { data } = (await browser.send("Page.captureScreenshot", { format: "png" })) as { data: string };
        writeFileSync(join(values.shots, `${name}${page.replaceAll(/\W+/g, "-")}.png`), Buffer.from(data, "base64"));
      }
    }
  }
  if (browser.exceptions.length) {
    failed = true;
    console.log(`FAIL  the page threw: ${browser.exceptions.join("; ")}`);
  }
} finally {
  browser.close();
}
process.exit(failed ? 1 : 0);
