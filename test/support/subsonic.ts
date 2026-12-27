// Calls the Worker's Subsonic API as a signed-in client would.
import { exports } from "cloudflare:workers";
import { createHash } from "node:crypto";
import { createUser } from "./library";

export const LISTENER = { email: "listener@example.com", subsonicPassword: "0123456789abcdef0123456789abcdef" };
const SALT = "c19b2d";

export const createListener = () => createUser(LISTENER.email, LISTENER.subsonicPassword);

// Parameters as an object, or as pairs when a key repeats.
type Params = Record<string, string> | [string, string][];

function url(method: string, params: Params): string {
  const t = createHash("md5")
    .update(LISTENER.subsonicPassword + SALT)
    .digest("hex");
  const pairs = Array.isArray(params) ? params : Object.entries(params);
  const query = new URLSearchParams([["u", LISTENER.email], ["t", t], ["s", SALT], ...pairs]);
  return `https://example.com/rest/${method}?${query}`;
}

// The body of a JSON answer, inside "subsonic-response".
export async function subsonicJson(method: string, params: Params = {}) {
  const pairs = Array.isArray(params) ? params : Object.entries(params);
  const response = await exports.default.fetch(url(method, [...pairs, ["f", "json"]]));
  const text = await response.text();
  if (!response.headers.get("content-type")?.includes("json")) throw new Error(`${method}: ${response.status} ${text}`);
  return (JSON.parse(text) as { "subsonic-response": Record<string, unknown> })["subsonic-response"];
}

export async function subsonicXml(method: string, params: Params = {}) {
  return (await exports.default.fetch(url(method, params))).text();
}

// The whole response, for answers that aren't JSON or XML. A redirect comes back as itself, never
// followed out to the bucket.
export const subsonicResponse = (method: string, params: Params = {}) =>
  exports.default.fetch(url(method, params), { redirect: "manual" });
