import type { MiddlewareHandler } from "hono";

// Rails' force_ssl (ActionDispatch::SSL; production sets FORCE_SSL): plain HTTP goes to the same URL over
// HTTPS, 301 for GET and HEAD and 308 otherwise (the 8.2 defaults), and every HTTPS answer carries HSTS.
// A loopback host is a test's, wrangler dev's or parity's, where Rails' development forces nothing.
const HSTS = "max-age=63072000; includeSubDomains";
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const PERMANENT = new Set(["GET", "HEAD"]);

export const forceSsl: MiddlewareHandler = async (c, next) => {
  const url = new URL(c.req.url);
  if (LOOPBACK.has(url.hostname)) return next();
  if (url.protocol === "http:") {
    url.protocol = "https:";
    return c.redirect(url.toString(), PERMANENT.has(c.req.method) ? 301 : 308);
  }
  await next();
  c.header("Strict-Transport-Security", HSTS);
};
