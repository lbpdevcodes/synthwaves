import { env } from "cloudflare:test";
import { sign } from "hono/utils/jwt/jwt";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetLibrary } from "../support/library";
import { bearer, listenerToken, rest } from "../support/rest";
import { createListener } from "../support/subsonic";

let listener: number;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
});

afterEach(() => vi.useRealTimers());

const hourFromNow = () => Math.floor(Date.now() / 1000) + 3600;
const encode = (part: object) => btoa(JSON.stringify(part)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

async function refusal(init: RequestInit) {
  const response = await rest("/api/v1/me", init);
  return [response.status, response.headers.get("content-type"), await response.json()];
}

const UNAUTHORIZED = [401, "application/json; charset=utf-8", { error: "Unauthorized" }];

describe("the /api/v1 bearer check", () => {
  it("refuses a request with no Authorization header", async () => {
    expect(await refusal({})).toEqual(UNAUTHORIZED);
  });

  it("refuses anything that isn't a token it signed", async () => {
    const forged = await sign({ user_id: listener, exp: hourFromNow() }, "some other secret", "HS256");
    const unsigned = `${encode({ alg: "none" })}.${encode({ user_id: listener, exp: hourFromNow() })}.`;

    for (const token of ["", "x", "a.b.c", forged, unsigned])
      expect(await refusal(bearer(token))).toEqual(UNAUTHORIZED);
  });

  it("refuses a token once its hour is up", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-14T09:00:00Z"));
    const token = await listenerToken();

    vi.setSystemTime(new Date("2026-12-14T09:59:59Z"));
    const lastSecond = await rest("/api/v1/me", bearer(token));
    vi.setSystemTime(new Date("2026-12-14T10:00:00Z"));

    expect(lastSecond.status).toBe(200);
    expect(await refusal(bearer(token))).toEqual(UNAUTHORIZED);
  });

  it("refuses a token whose user is gone", async () => {
    const token = await listenerToken();
    await env.DB.prepare("DELETE FROM users").run();

    expect(await refusal(bearer(token))).toEqual(UNAUTHORIZED);
  });

  it("takes a token signed with its secret whatever else the header says, as Rails strips every 'Bearer '", async () => {
    const token = await listenerToken();

    expect((await rest("/api/v1/me", { headers: { authorization: token } })).status).toBe(200);
    expect((await rest("/api/v1/me", { headers: { authorization: `Bearer Bearer ${token}` } })).status).toBe(200);
    expect(await refusal({ headers: { authorization: `bearer ${token}` } })).toEqual(UNAUTHORIZED);
  });

  it("leaves a path the API doesn't have to the 404, signed in or not", async () => {
    expect((await rest("/api/v1/nothing-here")).status).toBe(404);
    expect((await rest("/api/v1/auth/token")).status).toBe(404);
  });
});
