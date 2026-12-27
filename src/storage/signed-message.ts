// A message only this Worker could have written, for a URL: JSON in base64url, then its HMAC-SHA256 under
// SECRET_KEY_BASE. It can be read by anyone and changed by no one.
export async function signMessage(env: Env, message: unknown): Promise<string> {
  const text = toBase64Url(JSON.stringify(message));
  return `${text}--${toHex(await crypto.subtle.sign("HMAC", await signingKey(env), encode(text)))}`;
}

// What signMessage was given, or null for anything it didn't sign. The digest is hex, so the last "--"
// splits it.
export async function readMessage(env: Env, signed: string): Promise<unknown> {
  const split = signed.lastIndexOf("--");
  const [text, digest] = [signed.slice(0, split), signed.slice(split + 2)];
  if (split < 1 || !/^(?:[0-9a-f]{2}){32}$/.test(digest)) return null;
  const genuine = await crypto.subtle.verify("HMAC", await signingKey(env), fromHex(digest), encode(text));
  return genuine ? JSON.parse(fromBase64Url(text)) : null;
}

const signingKey = (env: Env) =>
  crypto.subtle.importKey("raw", encode(env.SECRET_KEY_BASE), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);

const encode = (text: string) => new TextEncoder().encode(text);

const toHex = (buffer: ArrayBuffer) =>
  [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

const fromHex = (hex: string) => new Uint8Array(hex.match(/../g)!.map((pair) => parseInt(pair, 16)));

const toBase64Url = (text: string) =>
  btoa(String.fromCharCode(...encode(text)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

const fromBase64Url = (text: string) =>
  new TextDecoder().decode(
    Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0)),
  );
