import bcrypt from "bcryptjs";
import { railsTimestamp } from "../lib/rails-time";
import { randomHex } from "./accounts";

export interface ApiKey {
  id: number;
  name: string;
  client_id: string;
  last_used_at: string | null;
}

// bcrypt's lowest cost. Its slowness protects a password somebody could guess, and nobody guesses 32
// random bytes, while every import signs in with one.
const COST = 4;

export const listApiKeys = async (db: D1Database, userId: number): Promise<ApiKey[]> =>
  (
    await db
      .prepare(
        `SELECT "id", "name", "client_id", "last_used_at" FROM "api_keys" WHERE "user_id" = ? ORDER BY "id" DESC`,
      )
      .bind(userId)
      .all<ApiKey>()
  ).results;

// The new key's client id and its secret, which is stored only as a digest and can't be read again.
export async function createApiKey(db: D1Database, userId: number, name: string) {
  const [clientId, secret, now] = [`bc_${randomHex(16)}`, randomHex(32), railsTimestamp(new Date())];
  await db
    .prepare(
      `INSERT INTO "api_keys" ("user_id", "name", "client_id", "secret_key_digest", "created_at", "updated_at")
       VALUES (?1, ?2, ?3, ?4, ?5, ?5)`,
    )
    .bind(userId, name, clientId, await bcrypt.hash(secret, COST), now)
    .run();
  return { clientId, secret };
}

export async function revokeApiKey(db: D1Database, userId: number, id: number): Promise<void> {
  await db.prepare(`DELETE FROM "api_keys" WHERE "id" = ? AND "user_id" = ?`).bind(id, userId).run();
}
