import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { createHash } from "node:crypto";
import { secureCompare } from "../lib/secure-compare";
import { normalizeEmailAddress, users, type User } from "../db/schema";
import type { SubsonicParams } from "./params";

const md5 = (text: string) => createHash("md5").update(text).digest("hex");

// "enc:" followed by the password's bytes in hex.
const decodePassword = (password: string) =>
  password.startsWith("enc:")
    ? (password.slice(4).match(/../g) ?? []).map((pair) => String.fromCharCode(parseInt(pair, 16))).join("")
    : password;

// The MD5 token (t, s) when the client sends one, else the password (p).
function validCredentials(stored: string, params: SubsonicParams): boolean {
  const [token, salt, password] = [params.present("t"), params.present("s"), params.present("p")];
  if (token && salt) return secureCompare(md5(stored + salt), token);
  return password ? secureCompare(stored, decodePassword(password)) : false;
}

// The signed-in user, or null for error 40. Follows synthwaves' SubsonicAuthentication.
export async function authenticate(db: D1Database, params: SubsonicParams): Promise<User | null> {
  const email = params.get("u");
  if (!email) return null;

  const user = await drizzle(db)
    .select()
    .from(users)
    .where(eq(users.emailAddress, normalizeEmailAddress(email)))
    .get();
  return user && validCredentials(user.subsonicPassword ?? "", params) ? user : null;
}
