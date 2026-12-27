import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { Hono, type Context } from "hono";
import { users } from "../db/schema";
import { railsTimestamp } from "../lib/rails-time";
import { decode64 } from "../lib/ruby";
import type { SignedIn } from "../rest/authentication";
import { clientIp, overLimit } from "../rest/rate-limit";
import { handleJson } from "./protocol";
import { gatewayTools } from "./tools";

// /mcp (AgentGatewayController): stateless JSON-RPC for MCP clients, signed in with an API key's
// client_id and secret over HTTP Basic, 60 requests a minute per client.
export const mcp = new Hono<SignedIn>();

mcp.post("/", async (c) => {
  const [clientId, secret] = basicCredentials(c.req.header("authorization"));
  if (await overLimit(c.env.DB, `mcp:${clientId || clientIp(c)}`, 60, 60)) {
    return rpcError(-32000, "Too many requests", 429);
  }
  const key = await authenticated(c.env.DB, clientId, secret);
  const user = key && (await drizzle(c.env.DB).select().from(users).where(eq(users.id, key.user_id)).get());
  if (!key || !user) {
    const response = rpcError(-32001, "Invalid or missing API key", 401);
    response.headers.set("WWW-Authenticate", 'Basic realm="Synthwaves MCP"');
    return response;
  }
  await c.env.DB.prepare(`UPDATE "api_keys" SET "last_used_at" = ?, "last_used_ip" = ? WHERE "id" = ?`)
    .bind(railsTimestamp(new Date()), clientIp(c), key.id)
    .run();
  c.set("user", user);

  const answer = await handleJson(await c.req.text(), gatewayTools(c as Context<SignedIn>));
  return answer === null ? new Response(null, { status: 202 }) : Response.json(answer);
});

mcp.all("/", () => new Response(null, { status: 405, headers: { Allow: "POST" } }));

const rpcError = (code: number, message: string, status: number) =>
  Response.json({ jsonrpc: "2.0", id: null, error: { code, message } }, { status });

// HttpAuthentication::Basic.user_name_and_password: the header's second word, base64-decoded as Ruby
// decodes it, split at the first colon.
function basicCredentials(header: string | undefined): [string, string] {
  const decoded = new TextDecoder().decode(decode64(header?.split(" ", 2)[1] ?? ""));
  const colon = decoded.indexOf(":");
  return colon === -1 ? [decoded, ""] : [decoded.slice(0, colon), decoded.slice(colon + 1)];
}

interface ApiKey {
  id: number;
  user_id: number;
  secret_key_digest: string;
}

// APIKey.active.find_by(client_id:)&.authenticate_secret_key(secret). A secret that passed bcrypt is
// remembered by its SHA-256 against the digest it matched (api_key_checks), so the next request
// skips bcrypt's cost 12.
async function authenticated(db: D1Database, clientId: string, secret: string): Promise<ApiKey | null> {
  if (clientId.trim() === "") return null;
  const key = await db
    .prepare(
      `SELECT "id", "user_id", "secret_key_digest" FROM "api_keys" WHERE "client_id" = ? AND ("expires_at" IS NULL OR "expires_at" > ?) LIMIT 1`,
    )
    .bind(clientId, railsTimestamp(new Date()))
    .first<ApiKey>();
  if (!key) return null;
  const hash = await sha256(secret);
  const remembered = await db
    .prepare(
      `SELECT 1 AS "one" FROM "api_key_checks" WHERE "api_key_id" = ? AND "secret_sha256" = ? AND "secret_key_digest" = ?`,
    )
    .bind(key.id, hash, key.secret_key_digest)
    .first();
  if (remembered) return key;
  if (!(await bcrypt.compare(secret, key.secret_key_digest))) return null;
  await db
    .prepare(
      `INSERT OR REPLACE INTO "api_key_checks" ("api_key_id", "secret_sha256", "secret_key_digest") VALUES (?, ?, ?)`,
    )
    .bind(key.id, hash, key.secret_key_digest)
    .run();
  return key;
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
