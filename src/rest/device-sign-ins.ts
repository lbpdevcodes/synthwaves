import type { Context } from "hono";
import { createHash } from "node:crypto";
import { railsTimestamp } from "../lib/rails-time";
import { blank, strip } from "../lib/ruby";
import { paramToS, requestParameters } from "./rails-params";
import { clientIp, overLimit } from "./rate-limit";
import { json } from "./respond";

// A TV that can't type a password asks for a code, shows it, and checks in with its secret until
// someone signed in on the web enters the code at /link (DeviceSignIn). Only the secret's digest is
// stored. Neither route takes a token; both answer no-store and are rate limited by address.
type Open = Context<{ Bindings: Env }>;

const LIFETIME = 10 * 60;
const CHECK_IN_INTERVAL = 5;
// No vowels, so a code never spells a word, and no 0, O, 1 or I.
const CODE_CHARACTERS = "BCDFGHJKLMNPQRSTVWXZ23456789";
const CODE_LENGTH = 8;
const TOO_MANY = { error: "Too many attempts. Try again later." };
const EXPIRED = { error: "This code has expired. Get a new one on the TV." };

// DeviceSignInsController#create: 10 a client in 10 minutes. DeviceSignIn.start deletes the expired
// sign-ins, then makes one named from the body's device_name.
export async function startDeviceSignIn(c: Open): Promise<Response> {
  if (await overLimit(c.env.DB, `device_sign_ins:${clientIp(c)}`, 10, 10 * 60)) return noStore(json(TOO_MANY, 429));
  const { body } = await requestParameters(c);
  const deviceName = normalizedName(paramToS(body.device_name));
  const code = newCode();
  const secret = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
  const now = new Date();
  await c.env.DB.batch([
    c.env.DB.prepare(`DELETE FROM "device_sign_ins" WHERE "device_sign_ins"."expires_at" < ?`).bind(
      railsTimestamp(now),
    ),
    c.env.DB.prepare(
      `INSERT INTO "device_sign_ins" ("code", "secret_digest", "device_name", "expires_at", "created_at", "updated_at") VALUES (?, ?, ?, ?, ?, ?)`,
    ).bind(
      code,
      digest(secret),
      deviceName,
      railsTimestamp(new Date(now.getTime() + LIFETIME * 1000)),
      railsTimestamp(now),
      railsTimestamp(now),
    ),
  ]);
  const shown = code.match(/.{4}/g)!.join("-");
  const link = `${new URL(c.req.url).origin}/link`;
  return noStore(
    json(
      {
        code: shown,
        secret,
        url: link,
        url_with_code: `${link}?code=${shown}`,
        expires_in: LIFETIME,
        interval: CHECK_IN_INTERVAL,
      },
      201,
    ),
  );
}

// DeviceSignInClaimsController#create: 30 a client a minute. A live sign-in found by its secret is
// pending (202) until approved; then the check-in that deletes it gets the user's Subsonic login, once.
export async function claimDeviceSignIn(c: Open): Promise<Response> {
  if (await overLimit(c.env.DB, `device_sign_in_claims:${clientIp(c)}`, 30, 60)) return noStore(json(TOO_MANY, 429));
  const { body } = await requestParameters(c);
  const secret = paramToS(body.secret);
  const signIn = blank(secret)
    ? null
    : await c.env.DB.prepare(
        `SELECT "id", "user_id" FROM "device_sign_ins" WHERE "expires_at" >= ? AND "secret_digest" = ? LIMIT 1`,
      )
        .bind(railsTimestamp(new Date()), digest(secret))
        .first<{ id: number; user_id: number | null }>();
  if (!signIn) return noStore(json(EXPIRED, 404));
  if (signIn.user_id === null) return noStore(json({ status: "pending" }, 202));

  const [claimed, user] = await c.env.DB.batch<{ email_address: string; subsonic_password: string | null }>([
    c.env.DB.prepare(`DELETE FROM "device_sign_ins" WHERE "id" = ? AND "user_id" IS NOT NULL`).bind(signIn.id),
    c.env.DB.prepare(`SELECT "email_address", "subsonic_password" FROM "users" WHERE "id" = ?`).bind(signIn.user_id),
  ]);
  const found = user!.results[0];
  if (claimed!.meta.changes !== 1 || !found) return noStore(json(EXPIRED, 404));
  return noStore(json({ email: found.email_address, subsonic_password: found.subsonic_password }));
}

const digest = (secret: string) => createHash("sha256").update(secret).digest("hex");

// SecureRandom picks each character uniformly; bytes past the last whole round of 28 are drawn again.
function newCode(): string {
  let code = "";
  while (code.length < CODE_LENGTH)
    for (const byte of crypto.getRandomValues(new Uint8Array(CODE_LENGTH)))
      if (byte < 252 && code.length < CODE_LENGTH) code += CODE_CHARACTERS[byte % 28];
  return code;
}

// normalizes :device_name: squished (every run of Unicode space one space, then stripped), its first
// 40 characters, or "TV" when nothing is left.
function normalizedName(name: string): string {
  const squished = strip(
    name.replace(/[\t\n\v\f\r \u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+/g, " "),
  );
  const first = Array.from(squished).slice(0, 40).join("");
  return blank(first) ? "TV" : first;
}

function noStore(response: Response): Response {
  response.headers.set("cache-control", "no-store");
  return response;
}
