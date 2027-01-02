import bcrypt from "bcryptjs";
import type { Context } from "hono";
import { deleteCookie, getSignedCookie, setSignedCookie } from "hono/cookie";
import { disconnectDevices } from "../connect/playback";
import { normalizeEmailAddress } from "../db/schema";
import { railsTimestamp } from "../lib/rails-time";
import { clientIp } from "../rest/rate-limit";

// The Authentication concern's session cookie. Rails signs its own with its secret_key_base, so a
// cookie from Rails never opens a Worker session: the apps keep their Subsonic credentials in the
// Keychain, and only a web sign-in sets one.
const COOKIE = "session_id";
// Rails' cookies.permanent is 20 years; a browser keeps a cookie at most 400 days.
const MAX_AGE = 400 * 24 * 60 * 60;

export interface SessionUser {
  id: number;
  email_address: string;
  subsonic_password: string | null;
}

// User.authenticate_by(email_address:, password:): the account with that email, if the password
// matches its bcrypt digest.
export async function authenticate(db: D1Database, email: string, password: string): Promise<number | null> {
  if (!password) return null;
  const user = await db
    .prepare(`SELECT "id", "password_digest" FROM "users" WHERE "email_address" = ? LIMIT 1`)
    .bind(normalizeEmailAddress(email))
    .first<{ id: number; password_digest: string }>();
  return user && (await bcrypt.compare(password, user.password_digest)) ? user.id : null;
}

// start_new_session_for: a sessions row naming the browser, and a signed cookie holding its id.
export async function startSession(c: Context<{ Bindings: Env }>, userId: number): Promise<void> {
  const now = railsTimestamp(new Date());
  const id = await c.env.DB.prepare(
    `INSERT INTO "sessions" ("user_id", "ip_address", "user_agent", "created_at", "updated_at")
     VALUES (?, ?, ?, ?, ?) RETURNING "id"`,
  )
    .bind(userId, clientIp(c), c.req.header("user-agent") ?? null, now, now)
    .first<number>("id");
  await setSignedCookie(c, COOKIE, String(id), c.env.SECRET_KEY_BASE, {
    path: "/",
    maxAge: MAX_AGE,
    httpOnly: true,
    secure: true,
    sameSite: "Lax",
  });
}

// resume_session: the user whose session the signed cookie names, while that session lasts.
export async function sessionUser<E extends { Bindings: Env }>(c: Context<E>): Promise<SessionUser | null> {
  const id = await sessionId(c);
  if (id === null) return null;
  return c.env.DB.prepare(
    `SELECT "users"."id", "email_address", "subsonic_password" FROM "sessions"
     INNER JOIN "users" ON "users"."id" = "sessions"."user_id" WHERE "sessions"."id" = ?`,
  )
    .bind(id)
    .first<SessionUser>();
}

// terminate_session: the row goes, and so does the cookie. A connection to the playback session was let in
// by a sign-in, so none outlasts one.
export async function endSession(c: Context<{ Bindings: Env }>): Promise<void> {
  const id = await sessionId(c);
  const userId =
    id !== null &&
    (await c.env.DB.prepare(`DELETE FROM "sessions" WHERE "id" = ? RETURNING "user_id"`)
      .bind(id)
      .first<number>("user_id"));
  if (userId) await disconnectDevices(c.env, userId);
  deleteCookie(c, COOKIE, { path: "/" });
}

// Every session of the user's but this one.
export async function endOtherSessions<E extends { Bindings: Env }>(c: Context<E>, userId: number): Promise<void> {
  await c.env.DB.prepare(`DELETE FROM "sessions" WHERE "user_id" = ? AND "id" <> ?`)
    .bind(userId, await sessionId(c))
    .run();
  await disconnectDevices(c.env, userId);
}

async function sessionId<E extends { Bindings: Env }>(c: Context<E>): Promise<number | null> {
  const value = await getSignedCookie(c, c.env.SECRET_KEY_BASE, COOKIE);
  return value && /^\d+$/.test(value) ? Number(value) : null;
}
