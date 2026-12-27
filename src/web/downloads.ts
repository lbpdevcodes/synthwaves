import { Hono } from "hono";
import type { Context } from "hono";

type Web = { Bindings: Env };

// The desktop app's latest builds, in the private bucket RELEASES under desktop/, by platform.
const BUILDS = new Map([
  ["mac", "synthwaves.fm.dmg"],
  ["windows", "synthwaves.fm.exe"],
  ["linux", "synthwaves.fm.AppImage"],
]);

export const downloads = new Hono<Web>();

downloads.get("/download", (c) => build(c, "mac"));
downloads.get("/download/:platform", (c) => build(c, c.req.param("platform")));

async function build(c: Context<Web>, platform: string) {
  const name = BUILDS.get(platform);
  const object = name && (await c.env.RELEASES.get(`desktop/${name}`));
  if (!object) return c.notFound();

  const headers = new Headers({ "content-disposition": `attachment; filename="${name}"` });
  object.writeHttpMetadata(headers);
  headers.set("content-length", String(object.size));
  headers.set("etag", object.httpEtag);
  return c.body(object.body, 200, Object.fromEntries(headers));
}
