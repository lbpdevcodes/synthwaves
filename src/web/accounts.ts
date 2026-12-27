import bcrypt from "bcryptjs";
import { normalizeEmailAddress } from "../db/schema";
import { railsTimestamp } from "../lib/rails-time";

// A bcrypt cost of 12, has_secure_password's. bcrypt reads only the first 72 bytes of a password.
const COST = 12;
const LONGEST = 72;
const SHORTEST = 8;

// Why a new password can't be used, or null when it can.
export function passwordTrouble(password: string, again: string): string | null {
  if (password.length < SHORTEST) return `Use a password of at least ${SHORTEST} characters.`;
  if (new TextEncoder().encode(password).length > LONGEST) return `Use a password of at most ${LONGEST} bytes.`;
  return password === again ? null : "The two passwords are different.";
}

export const hashPassword = (password: string) => bcrypt.hash(password, COST);

export const isEmailAddress = (text: string) => /^[^\s@]+@[^\s@]+$/.test(text.trim());

export async function changePassword(db: D1Database, userId: number, password: string): Promise<void> {
  await save(db, userId, "password_digest", await hashPassword(password));
}

// Stored as it is, since Subsonic's token is made from the password itself.
export const setSubsonicPassword = (db: D1Database, userId: number, password: string): Promise<void> =>
  save(db, userId, "subsonic_password", password);

async function save(db: D1Database, userId: number, column: string, value: string): Promise<void> {
  await db
    .prepare(`UPDATE "users" SET "${column}" = ?, "updated_at" = ? WHERE "id" = ?`)
    .bind(value, railsTimestamp(new Date()), userId)
    .run();
}

// SecureRandom.hex.
export const randomHex = (bytes: number) =>
  [...crypto.getRandomValues(new Uint8Array(bytes))].map((byte) => byte.toString(16).padStart(2, "0")).join("");

export const hasAccount = async (db: D1Database): Promise<boolean> =>
  (await db.prepare(`SELECT 1 AS "one" FROM "users" LIMIT 1`).first()) !== null;

// The library's first account, or null when it already has one: one statement, so two people finishing
// setup at once make one account.
export async function createFirstAccount(db: D1Database, email: string, password: string): Promise<number | null> {
  const now = railsTimestamp(new Date());
  return db
    .prepare(
      `INSERT INTO "users" ("email_address", "password_digest", "subsonic_password", "created_at", "updated_at")
       SELECT ?1, ?2, ?3, ?4, ?4 WHERE NOT EXISTS (SELECT 1 FROM "users") RETURNING "id"`,
    )
    .bind(normalizeEmailAddress(email), await hashPassword(password), randomHex(16), now)
    .first<number>("id");
}
