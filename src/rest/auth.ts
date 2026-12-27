import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { Context } from "hono";
import { apiKeys, normalizeEmailAddress, users } from "../db/schema";
import { railsTimestamp, storedMillis } from "../lib/rails-time";
import { secureCompare } from "../lib/secure-compare";
import { clientIp, overLimit } from "./rate-limit";
import { allParams, bodyParams } from "./request-params";
import { json } from "./respond";
import { mintToken } from "./tokens";

type AuthContext = Context<{ Bindings: Env }>;

const invalidCredentials = () => json({ error: "Invalid credentials" }, 401);

// AuthController#create: an API key's client id and secret.
export async function createToken(c: AuthContext): Promise<Response> {
  const params = await allParams(c);
  const db = drizzle(c.env.DB);
  const clientId = params.get("client_id");
  const key =
    clientId === undefined ? undefined : await db.select().from(apiKeys).where(eq(apiKeys.clientId, clientId)).get();
  if (!key || !(await bcrypt.compare(params.get("secret_key") ?? "", key.secretKeyDigest))) return invalidCredentials();
  if (key.expiresAt !== null && storedMillis(key.expiresAt) < Date.now())
    return json({ error: "API key has expired" }, 401);

  await db
    .update(apiKeys)
    .set({ lastUsedAt: railsTimestamp(new Date()), lastUsedIp: clientIp(c) })
    .where(eq(apiKeys.id, key.id));
  return json(await mintToken(c.env, { user_id: key.userId, api_key_id: key.id }));
}

// AuthController#native_token: the email and Subsonic password the apps signed in with, read from the
// body only, since query strings end up in logs. Ten tries per email (or address) in three minutes.
export async function createNativeToken(c: AuthContext): Promise<Response> {
  const body = await bodyParams(c);
  const email = body.get("email") ?? "";
  if (await overLimit(c.env.DB, `native_token:${email.trim() ? email : clientIp(c)}`, 10, 180))
    return json({ error: "Too many attempts. Try again later." }, 429);

  const userId = await subsonicPasswordUser(c.env.DB, email, body.get("subsonic_password") ?? "");
  return userId === null ? invalidCredentials() : json(await mintToken(c.env, { user_id: userId }));
}

// User.authenticate_by_subsonic_password.
async function subsonicPasswordUser(db: D1Database, email: string, password: string): Promise<number | null> {
  const user = await drizzle(db)
    .select({ id: users.id, subsonicPassword: users.subsonicPassword })
    .from(users)
    .where(eq(users.emailAddress, normalizeEmailAddress(email)))
    .get();
  const stored = user?.subsonicPassword;
  return user && stored?.trim() && password.trim() && secureCompare(stored, password) ? user.id : null;
}
