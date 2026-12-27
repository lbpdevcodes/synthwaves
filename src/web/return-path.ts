import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { isAppPage } from "./app-pages";

// Where a visitor sent to sign in was going, as Rails' return_to_after_authenticating keeps it. Only
// POST /session reads it, so the cookie goes only there, for ten minutes.
const COOKIE = "return_to";
const OPTIONS = { path: "/session", httpOnly: true, secure: true, sameSite: "Lax" } as const;

export function rememberReturnPath(c: Context, path: string): void {
  setCookie(c, COOKIE, path, { ...OPTIONS, maxAge: 600 });
}

// The remembered path, once, if it is one of the app's own pages. Nothing else is trusted: a browser
// reads "//host", "/\host" and "/<tab>/host" alike as another site.
export function takeReturnPath(c: Context): string | null {
  const path = getCookie(c, COOKIE);
  if (path === undefined) return null;
  deleteCookie(c, COOKIE, OPTIONS);
  return isAppPage(path) ? path : null;
}
