// Encrypts a column value (such as users.youtube_api_key) with AES-256-GCM.
// Stored as "v1:<iv>:<ciphertext and tag>", both base64. The key is a base64
// 32-byte Worker secret, FIELD_ENCRYPTION_KEY.
const VERSION = "v1";

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (character) => character.charCodeAt(0));

const importKey = (keyBase64: string) =>
  crypto.subtle.importKey("raw", fromBase64(keyBase64), "AES-GCM", false, ["encrypt", "decrypt"]);

export async function encryptField(plaintext: string, keyBase64: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new TextEncoder().encode(plaintext);
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await importKey(keyBase64), data);
  return `${VERSION}:${toBase64(iv)}:${toBase64(new Uint8Array(ciphertext))}`;
}

export async function decryptField(stored: string, keyBase64: string): Promise<string> {
  const [version, iv, ciphertext] = stored.split(":");
  if (version !== VERSION || !iv || !ciphertext) throw new Error("decryptField: unknown format");

  const key = await importKey(keyBase64);
  const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(iv) }, key, fromBase64(ciphertext));
  return new TextDecoder().decode(plaintext);
}
