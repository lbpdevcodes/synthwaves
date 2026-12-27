import { randomBytes } from "node:crypto";

// The secrets a site can't run without, each made at random the first time it is missing. One it has is
// never replaced: that would sign everyone out, or lock what the old one encrypted.
const NEEDED: Record<string, () => string> = {
  SECRET_KEY_BASE: () => randomBytes(64).toString("hex"),
  FIELD_ENCRYPTION_KEY: () => randomBytes(32).toString("base64"),
};

// The ones missing from what the site has. A site that has never run also gets the code its owner needs
// to make the account (/setup).
export function missingSecrets(has: (name: string) => boolean): Record<string, string> {
  const missing = Object.entries(NEEDED).filter(([name]) => !has(name));
  const secrets = Object.fromEntries(missing.map(([name, make]) => [name, make()]));
  const neverRan = !has("SECRET_KEY_BASE");
  return neverRan && !has("SETUP_CODE") ? { ...secrets, SETUP_CODE: randomBytes(10).toString("hex") } : secrets;
}
