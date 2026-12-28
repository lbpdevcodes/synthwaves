import { beforeEach, describe, expect, it } from "vitest";
import { resetLibrary } from "../support/library";
import { createVisitor, open, SHELL, signedIn } from "../support/web";

const ON = { LANDING_PAGE: "on" };
const visit = (path = "/", cookie?: string) => open(path, cookie, {}, ON);

beforeEach(async () => {
  await resetLibrary();
  await createVisitor();
});

describe("the landing page, on a site that turns it on", () => {
  it("greets a visitor who isn't signed in", async () => {
    const response = await visit();

    expect(response.status).toBe(200);
    expect(await response.text()).toContain("<h1");
  });

  it("leads to each download, the source and sign-in", async () => {
    const page = await (await visit()).text();

    for (const link of [
      "/download",
      "/download/mac",
      "/download/windows",
      "/download/linux",
      "https://github.com/lbpdevcodes/synthwaves",
      "https://github.com/lbpdevcodes/synthwaves#host-your-own",
      "/session/new",
    ])
      expect(page).toContain(`href="${link}"`);
  });

  it("names the server's and the desktop app's code on GitHub, in the bar at the top", async () => {
    const page = await (await visit()).text();
    const bar = page.slice(page.indexOf("<nav"), page.indexOf("</nav>"));

    expect(bar).toMatch(/href="https:\/\/github\.com\/lbpdevcodes\/synthwaves" aria-label="Server on GitHub"/);
    expect(bar).toMatch(
      /href="https:\/\/github\.com\/lbpdevcodes\/synthwaves-desktop" aria-label="Desktop app on GitHub"/,
    );
    expect(bar).toContain('href="/session/new"');
  });

  it("opens every GitHub link in a new tab", async () => {
    const links = (await (await visit()).text()).match(/<a [^>]*href="https:\/\/github\.com[^>]*>/g)!;

    expect(links).toHaveLength(5);
    for (const link of links) expect(link).toContain('target="_blank" rel="noopener"');
  });

  it("doesn't offer the iPhone app, until this project makes it", async () => {
    expect(await (await visit()).text()).not.toMatch(/iPhone|apps\.apple\.com/);
  });

  it("is never kept, since the same address is the app once signed in", async () => {
    expect((await visit()).headers.get("cache-control")).toBe("private, no-store");
  });

  it("gives way to the app for a signed-in visitor", async () => {
    expect(await (await visit("/", await signedIn())).text()).toBe(SHELL);
  });

  it("is only the front page: the others still lead to sign-in", async () => {
    const response = await visit("/playlists");

    expect([response.status, response.headers.get("location")]).toEqual([302, "/session/new"]);
  });
});

it("is not there unless turned on, so a library's own address leads to its sign-in", async () => {
  const response = await open("/");

  expect([response.status, response.headers.get("location")]).toEqual([302, "/session/new"]);
});
