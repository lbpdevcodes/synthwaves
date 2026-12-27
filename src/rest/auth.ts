import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { Context } from "hono";
import { apiKeys } from "../db/schema";
import { railsTimestamp, storedMillis } from "../lib/rails-time";
import { clientIp } from "./rate-limit";
import { allParams } from "./request-params";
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
