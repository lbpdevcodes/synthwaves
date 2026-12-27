import { exports } from "cloudflare:workers";
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";

const visit = (path: string) => exports.default.fetch(`https://example.com${path}`, { redirect: "manual" });

const store = (name: string, body: string, contentType: string) =>
  env.RELEASES.put(name, body, { httpMetadata: { contentType } });

const answer = async (response: Response) => [
  response.status,
  response.headers.get("content-type"),
  await response.text(),
];

describe("the Mac app's files", () => {
  it("serves the latest disk image at /download, named as a file to save", async () => {
    await store("synthwaves.fm.dmg", "latest image", "application/x-apple-diskimage");

    const response = await visit("/download");

    expect(response.headers.get("content-disposition")).toBe('attachment; filename="synthwaves.fm.dmg"');
    expect(await answer(response)).toEqual([200, "application/x-apple-diskimage", "latest image"]);
  });

  it("serves the Sparkle feed at /appcast.xml", async () => {
    await store("appcast.xml", "<rss></rss>", "application/xml");

    expect(await answer(await visit("/appcast.xml"))).toEqual([200, "application/xml", "<rss></rss>"]);
  });

  it("serves the version a feed names under /releases", async () => {
    await store("synthwaves.fm-1.2.dmg", "version 1.2", "application/x-apple-diskimage");

    expect(await answer(await visit("/releases/synthwaves.fm-1.2.dmg"))).toEqual([
      200,
      "application/x-apple-diskimage",
      "version 1.2",
    ]);
  });

  it("tells a downloader the file's size", async () => {
    await store("synthwaves.fm-1.2.dmg", "version 1.2", "application/x-apple-diskimage");

    const response = await visit("/releases/synthwaves.fm-1.2.dmg");
    await response.body?.cancel();

    expect(response.headers.get("content-length")).toBe("11");
  });

  it("answers 404 for a file the bucket doesn't hold", async () => {
    await env.RELEASES.delete("synthwaves.fm.dmg");

    for (const path of ["/download", "/releases/synthwaves.fm-9.9.dmg"]) {
      const response = await visit(path);
      expect([path, response.status, await response.text()]).toEqual([path, 404, "404 Not Found"]);
    }
  });
});
