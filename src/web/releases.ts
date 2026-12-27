import { Hono } from "hono";
import type { Context } from "hono";

type Web = { Bindings: Env };

// The Mac app's files, in the private bucket RELEASES: each version's disk image, the latest one under a
// plain name, and the Sparkle feed that installed copies read.
const LATEST = "synthwaves.fm.dmg";

export const releases = new Hono<Web>();

releases.get("/download", (c) => file(c, LATEST, { "content-disposition": `attachment; filename="${LATEST}"` }));
releases.get("/appcast.xml", (c) => file(c, "appcast.xml"));
releases.get("/releases/:file", (c) => file(c, c.req.param("file")));

async function file(c: Context<Web>, name: string, extra: Record<string, string> = {}) {
  const object = await c.env.RELEASES.get(name);
  if (!object) return c.notFound();

  const headers = new Headers(extra);
  object.writeHttpMetadata(headers);
  headers.set("content-length", String(object.size));
  headers.set("etag", object.httpEtag);
  return c.body(object.body, 200, Object.fromEntries(headers));
}
