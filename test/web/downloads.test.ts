import { exports } from "cloudflare:workers";
import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";

const visit = (path: string) => exports.default.fetch(`https://example.com${path}`, { redirect: "manual" });

const BUILDS = {
  mac: ["synthwaves.fm.dmg", "application/x-apple-diskimage"],
  windows: ["synthwaves.fm.exe", "application/vnd.microsoft.portable-executable"],
  linux: ["synthwaves.fm.AppImage", "application/vnd.appimage"],
} as const;

const store = (platform: keyof typeof BUILDS) => {
  const [name, contentType] = BUILDS[platform];
  return env.RELEASES.put(`desktop/${name}`, `${platform} build`, { httpMetadata: { contentType } });
};

describe("the desktop app's downloads", () => {
  beforeEach(async () => {
    const { objects } = await env.RELEASES.list();
    await env.RELEASES.delete(objects.map(({ key }) => key));
  });

  it.each(["mac", "windows", "linux"] as const)(
    "serves the latest %s build, named as a file to save",
    async (platform) => {
      await store(platform);

      const response = await visit(`/download/${platform}`);

      const [name, contentType] = BUILDS[platform];
      expect([
        response.status,
        response.headers.get("content-type"),
        response.headers.get("content-disposition"),
      ]).toEqual([200, contentType, `attachment; filename="${name}"`]);
      expect(await response.text()).toBe(`${platform} build`);
    },
  );

  it("serves the Mac build at /download", async () => {
    await store("mac");

    expect(await (await visit("/download")).text()).toBe("mac build");
  });

  it("tells a downloader the file's size", async () => {
    await store("mac");

    const response = await visit("/download/mac");
    await response.body?.cancel();

    expect(response.headers.get("content-length")).toBe("9");
  });

  it("answers 404 for a build that isn't there, never the old Mac app's", async () => {
    await env.RELEASES.put("synthwaves.fm.dmg", "the old app");

    expect((await visit("/download")).status).toBe(404);
  });

  it.each(["/download/amiga", "/download/toString"])("answers 404 at %s, no platform of ours", async (path) => {
    expect((await visit(path)).status).toBe(404);
  });
});
