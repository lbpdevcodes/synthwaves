import type { Context } from "hono";
import { API_THEME } from "../rest/profile";
import { json } from "../rest/respond";
import { sessionUser } from "./sessions";

// API::V1::NativeController#credentials: once the login page has set its cookie, the apps trade
// it for the Subsonic credentials they keep in the Keychain (WebCredentialFetcher.swift). Signed
// out, Rails' require_authentication sends the request to the login page.
export async function nativeCredentials(c: Context<{ Bindings: Env }>): Promise<Response> {
  const user = await sessionUser(c);
  if (!user) return c.redirect("/session/new", 302);
  return json({ email: user.email_address, subsonic_password: user.subsonic_password, theme: API_THEME });
}
