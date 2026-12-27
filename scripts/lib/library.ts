import { ScriptError } from "./errors.ts";

const LOCAL = ["localhost", "127.0.0.1", "[::1]"];

// The address of the library a command works with, from --host or SYNTHWAVES_HOST. There is no default:
// each library is its owner's, and an API key is sent there. It may be typed without https://.
export function libraryAt(given?: string, known = process.env.SYNTHWAVES_HOST): string {
  const typed = given || known;
  if (!typed) throw new ScriptError("say which library is yours: pass --host URL, or set SYNTHWAVES_HOST");
  const url = URL.parse(typed.includes("://") ? typed : `https://${typed}`);
  if (!url?.hostname || !["https:", "http:"].includes(url.protocol)) throw new ScriptError(`not an address: ${typed}`);
  if (url.protocol === "http:" && !LOCAL.includes(url.hostname))
    throw new ScriptError(`${typed} has to start with https://, so nobody can read your key on the way`);
  return url.origin;
}
