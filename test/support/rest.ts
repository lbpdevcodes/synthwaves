// Calls the Worker's REST API (/api/v1) as its clients do.
import { exports } from "cloudflare:workers";
import { env } from "cloudflare:test";
import bcrypt from "bcryptjs";
import { mintToken } from "../../src/rest/tokens";
import { LISTENER } from "./subsonic";

export const rest = (path: string, init: RequestInit = {}) => exports.default.fetch(`https://example.com${path}`, init);

export const postJson = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  rest(path, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

export const bearer = (token: string) => ({ headers: { authorization: `Bearer ${token}` } });

// An API key as /settings makes one, hashed at bcrypt's lowest cost so tests stay fast.
export async function createApiKey(
  userId: number,
  { clientId = "bc_0123456789abcdef0123456789abcdef", secret = "s3cret-key", expiresAt = null as string | null } = {},
) {
  await env.DB.prepare(
    `INSERT INTO api_keys (user_id, name, client_id, secret_key_digest, expires_at, created_at, updated_at)
     VALUES (?, 'Laptop', ?, ?, ?, '2026-12-01 10:00:00.000000', '2026-12-01 10:00:00.000000')`,
  )
    .bind(userId, clientId, bcrypt.hashSync(secret, 4), expiresAt)
    .run();
  return { clientId, secret };
}

// A token for the listener, signed as auth/token signs one.
export async function listenerToken(): Promise<string> {
  const userId = await env.DB.prepare(`SELECT id FROM users WHERE email_address = ?`)
    .bind(LISTENER.email)
    .first<number>("id");
  return (await mintToken(env, { user_id: userId! })).token;
}

// What a signed-in request answers: its status, type, and JSON body (null when empty, the text when
// it isn't JSON). A body goes as it is, with its type.
export async function send(method: string, path: string, body?: { text: string; type: string }) {
  const { headers } = bearer(await listenerToken());
  const response = await rest(path, {
    method,
    headers: body ? { ...headers, "content-type": body.type } : headers,
    body: body?.text,
  });
  return answered(response);
}

// The same, with a multipart body, so a file goes as its bytes.
export async function sendMultipart(method: string, path: string, form: FormData) {
  const { headers } = bearer(await listenerToken());
  return answered(await rest(path, { method, headers, body: form }));
}

async function answered(response: Response) {
  const text = await response.text();
  const type = response.headers.get("content-type");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a test reads whatever JSON the API answered
  const parsed = (text && type?.includes("json") ? JSON.parse(text) : text || null) as any;
  return { status: response.status, type, body: parsed };
}

// The same, with a JSON body.
export const sendJson = (method: string, path: string, body?: unknown) =>
  send(method, path, body === undefined ? undefined : { text: JSON.stringify(body), type: "application/json" });

// The same, with a form body: the fields in order, so a key can repeat.
export const sendForm = (method: string, path: string, fields: [string, string][]) =>
  send(method, path, { text: new URLSearchParams(fields).toString(), type: "application/x-www-form-urlencoded" });

// The JSON a signed-in GET answers, with its status.
export const getJson = (path: string) => sendJson("GET", path);
