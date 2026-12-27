import { env } from "cloudflare:test";
import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { resetLibrary } from "../support/library";
import { rest } from "../support/rest";
import { createListener, LISTENER } from "../support/subsonic";

const LONG_AGO = "2026-01-01 00:00:00.000000";
const LATER = "2999-01-01 00:00:00.000000";
const EXPIRED = { error: "This code has expired. Get a new one on the TV." };
const TOO_MANY = { error: "Too many attempts. Try again later." };

let listener: number;

beforeEach(async () => {
  await env.DB.batch([env.DB.prepare("DELETE FROM rate_limits"), env.DB.prepare("DELETE FROM device_sign_ins")]);
  await resetLibrary();
  listener = await createListener();
});

const digest = (secret: string) => createHash("sha256").update(secret).digest("hex");
const signIns = async () => (await env.DB.prepare("SELECT * FROM device_sign_ins ORDER BY id").all()).results;
const seed = (secret: string, { user = null as number | null, expiresAt = LATER } = {}) =>
  env.DB.prepare(
    `INSERT INTO device_sign_ins (code, secret_digest, device_name, user_id, expires_at, created_at, updated_at)
     VALUES (?, ?, 'TV', ?, ?, ?, ?)`,
  )
    .bind(secret.toUpperCase().slice(0, 8), digest(secret), user, expiresAt, LONG_AGO, LONG_AGO)
    .run();
const post = async (path: string, body?: unknown, ip = "203.0.113.9") => {
  const response = await rest(path, {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": ip },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const answer = (await response.json()) as Record<string, string>;
  return { status: response.status, cache: response.headers.get("cache-control"), body: answer };
};
const start = (body?: unknown, path = "/api/v1/device_sign_ins") => post(path, body);
const claim = (secret: unknown) => post("/api/v1/device_sign_in_claim", { secret });

describe("POST /api/v1/device_sign_ins", () => {
  it("starts a sign-in: a code shown with a dash, a secret, the link, and how long and how often", async () => {
    const before = Date.now();
    const { status, cache, body } = await start({ device_name: "  Living   Room\tTV " });

    const [row] = (await signIns()) as Record<string, string | number | null>[];
    expect([status, cache]).toEqual([201, "no-store"]);
    expect(body.code!).toMatch(/^[BCDFGHJKLMNPQRSTVWXZ2-9]{4}-[BCDFGHJKLMNPQRSTVWXZ2-9]{4}$/);
    expect(body).toEqual({
      code: body.code,
      secret: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      url: "https://example.com/link",
      url_with_code: `https://example.com/link?code=${body.code}`,
      expires_in: 600,
      interval: 5,
    });
    expect(row).toMatchObject({
      code: body.code!.replace("-", ""),
      secret_digest: digest(body.secret!),
      device_name: "Living Room TV",
      user_id: null,
    });
    const expires = Date.parse(`${(row!.expires_at as string).replace(" ", "T")}Z`);
    expect(expires - before).toBeGreaterThanOrEqual(600_000 - 1000);
    expect(expires - Date.now()).toBeLessThanOrEqual(600_000);
  });

  it("names the device TV without a name, keeps its first 40 characters, and reads it from the body only", async () => {
    await start();
    await start({ device_name: "x".repeat(50) });
    await start({ device_name: 5 });
    await start({ device_name: "  " });
    await start(undefined, "/api/v1/device_sign_ins?device_name=Den");

    expect((await signIns()).map((row) => row.device_name)).toEqual(["TV", "x".repeat(40), "5", "TV", "TV"]);
  });

  it("deletes expired sign-ins as it starts one", async () => {
    await seed("stale", { expiresAt: LONG_AGO });

    await start();

    expect(await signIns()).toHaveLength(1);
    expect((await signIns())[0]!.secret_digest).not.toBe(digest("stale"));
  });

  it("answers 429 after ten starts in ten minutes from one address", async () => {
    for (let i = 0; i < 10; i++) expect((await start()).status).toBe(201);

    expect(await start()).toMatchObject({ status: 429, cache: "no-store", body: TOO_MANY });
    expect((await post("/api/v1/device_sign_ins", {}, "198.51.100.1")).status).toBe(201);
  });
});

describe("POST /api/v1/device_sign_in_claim", () => {
  it("answers 202 while nobody has entered the code", async () => {
    await seed("waiting");

    expect(await claim("waiting")).toEqual({ status: 202, cache: "no-store", body: { status: "pending" } });
  });

  it("hands over the user's email and Subsonic password once, deleting the sign-in", async () => {
    await seed("approved", { user: listener });

    expect(await claim("approved")).toMatchObject({
      status: 200,
      body: { email: LISTENER.email, subsonic_password: LISTENER.subsonicPassword },
    });
    expect(await signIns()).toEqual([]);
    expect(await claim("approved")).toMatchObject({ status: 404, body: EXPIRED });
  });

  it("answers 404 for an unknown, blank or expired secret", async () => {
    await seed("old", { user: listener, expiresAt: LONG_AGO });

    for (const secret of ["nope", "", undefined, "old"])
      expect(await claim(secret)).toMatchObject({ status: 404, body: EXPIRED });
    expect(await signIns()).toHaveLength(1);
  });

  it("answers 429 after thirty check-ins a minute from one address", async () => {
    for (let i = 0; i < 30; i++) expect((await claim("nope")).status).toBe(404);

    expect(await claim("nope")).toMatchObject({ status: 429, body: TOO_MANY });
  });
});
