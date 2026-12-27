import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetLibrary } from "../support/library";
import { bearer, createApiKey, postJson, rest } from "../support/rest";
import { createListener } from "../support/subsonic";

let listener: number;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
});

afterEach(() => vi.useRealTimers());

const claimsOf = (token: string) => JSON.parse(atob(token.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/")));

async function answer(response: Response) {
  const body = (await response.json()) as { token: string; expires_in: number; error?: string };
  return { status: response.status, type: response.headers.get("content-type"), body };
}

describe("POST /api/v1/auth/token", () => {
  it("mints an hour-long token for a valid key, naming its user and the key", async () => {
    const key = await createApiKey(listener);
    const keyId = (await env.DB.prepare("SELECT id FROM api_keys").first<{ id: number }>())!.id;

    const { status, type, body } = await answer(
      await postJson("/api/v1/auth/token", { client_id: key.clientId, secret_key: key.secret }),
    );

    expect([status, type, body.expires_in]).toEqual([200, "application/json; charset=utf-8", 3600]);
    const claims = claimsOf(body.token);
    expect(claims).toMatchObject({ user_id: listener, api_key_id: keyId });
    expect(claims.exp - Math.floor(Date.now() / 1000)).toBeGreaterThanOrEqual(3599);
    expect((await rest("/api/v1/me", bearer(body.token))).status).toBe(200);
  });

  it("refuses a wrong secret, an unknown key, or none", async () => {
    const key = await createApiKey(listener);

    for (const credentials of [
      { client_id: key.clientId, secret_key: "wrong" },
      { client_id: "bc_unknown", secret_key: key.secret },
      { client_id: key.clientId },
      {},
    ])
      expect(await answer(await postJson("/api/v1/auth/token", credentials))).toEqual({
        status: 401,
        type: "application/json; charset=utf-8",
        body: { error: "Invalid credentials" },
      });
  });

  it("refuses an expired key with its own reason, and takes one that expires later", async () => {
    const expired = await createApiKey(listener, {
      clientId: "bc_expired",
      expiresAt: "2026-01-01 00:00:00.000000",
    });
    const later = await createApiKey(listener, { clientId: "bc_later", expiresAt: "2099-01-01 00:00:00.000000" });

    expect(
      await answer(await postJson("/api/v1/auth/token", { client_id: expired.clientId, secret_key: expired.secret })),
    ).toMatchObject({ status: 401, body: { error: "API key has expired" } });
    expect((await postJson("/api/v1/auth/token", { client_id: later.clientId, secret_key: later.secret })).status).toBe(
      200,
    );
  });

  it("records when and from where the key was last used", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-14T09:08:07.654Z"));
    const key = await createApiKey(listener);

    await postJson(
      "/api/v1/auth/token",
      { client_id: key.clientId, secret_key: key.secret },
      { "cf-connecting-ip": "203.0.113.9" },
    );

    expect(await env.DB.prepare("SELECT last_used_at, last_used_ip FROM api_keys").first()).toEqual({
      last_used_at: "2026-12-14 09:08:07.654000",
      last_used_ip: "203.0.113.9",
    });
  });

  it("takes the key from a form or the query string too", async () => {
    const key = await createApiKey(listener);
    const form = new URLSearchParams({ client_id: key.clientId, secret_key: key.secret });

    const fromForm = await rest("/api/v1/auth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
    const fromQuery = await rest(`/api/v1/auth/token?${form}`, { method: "POST" });

    expect([fromForm.status, fromQuery.status]).toEqual([200, 200]);
  });

  it("answers 400 for a body that isn't JSON", async () => {
    const response = await rest("/api/v1/auth/token", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{nope",
    });

    expect(response.status).toBe(400);
  });
});
