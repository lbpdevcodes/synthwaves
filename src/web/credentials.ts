import type { Context } from "hono";
import { API_THEME } from "../rest/profile";
import { json } from "../rest/respond";
import { sessionUser } from "./sessions";

// API::V1::NativeController#credentials: the desktop app trades its session for these, and makes the
// token it edits the library with from them (auth/native_token). Signed out, it is sent to sign in.
export async function nativeCredentials(c: Context<{ Bindings: Env }>): Promise<Response> {
  const user = await sessionUser(c);
  if (!user) return c.redirect("/session/new", 302);
  return json({ email: user.email_address, subsonic_password: user.subsonic_password, theme: API_THEME });
}
