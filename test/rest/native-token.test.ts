import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createUser, resetLibrary } from "../support/library";
import { bearer, postJson, rest } from "../support/rest";
import { createListener, LISTENER } from "../support/subsonic";

let listener: number;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
});

afterEach(() => vi.useRealTimers());

const mint = (body: unknown) => postJson("/api/v1/auth/native_token", body);
const good = { email: LISTENER.email, subsonic_password: LISTENER.subsonicPassword };

describe("POST /api/v1/auth/native_token", () => {
  it("mints an hour-long token from the account's email and Subsonic password", async () => {
    const response = await mint({ ...good, email: `  ${LISTENER.email.toUpperCase()} ` });
    const body = (await response.json()) as { token: string; expires_in: number };

    expect([response.status, body.expires_in]).toEqual([200, 3600]);
    const claims = JSON.parse(atob(body.token.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/")));
    expect(Object.keys(claims).sort()).toEqual(["exp", "user_id"]);
    expect(claims.user_id).toBe(listener);
    expect((await rest("/api/v1/me", bearer(body.token))).status).toBe(200);
  });

  it("refuses a wrong password, an unknown email, a blank password, or an account with none", async () => {
    await createUser("nopassword@example.com", "");

    for (const body of [
      { ...good, subsonic_password: "wrong" },
      { ...good, email: "nobody@example.com" },
      { ...good, subsonic_password: "  " },
      { email: "nopassword@example.com", subsonic_password: "" },
      {},
    ]) {
      const response = await mint(body);
      expect([response.status, response.headers.get("content-type"), await response.json()]).toEqual([
        401,
        "application/json; charset=utf-8",
        { error: "Invalid credentials" },
      ]);
    }
  });

  it("reads the body only, never the query string", async () => {
    const response = await rest(`/api/v1/auth/native_token?${new URLSearchParams(good)}`, { method: "POST" });

    expect(response.status).toBe(401);
  });

  it("allows ten tries per email in three minutes, good or bad, then answers 429", async () => {
    for (let attempt = 1; attempt <= 10; attempt++) expect((await mint(good)).status).toBe(200);

    const limited = await mint(good);

    expect([limited.status, limited.headers.get("content-type"), await limited.json()]).toEqual([
      429,
      "application/json; charset=utf-8",
      { error: "Too many attempts. Try again later." },
    ]);
  });

  it("counts each email as sent, and lets an email try again once its three minutes pass", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-14T09:00:00Z"));
    for (let attempt = 1; attempt <= 11; attempt++) await mint(good);

    const otherSpelling = await mint({ ...good, email: LISTENER.email.toUpperCase() });
    vi.setSystemTime(new Date("2026-12-14T09:03:00Z"));
    const afterWindow = await mint(good);

    expect([otherSpelling.status, afterWindow.status]).toEqual([200, 200]);
  });

  it("opens the three minutes with the first try, not the latest", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-14T09:00:00Z"));
    await mint(good);
    vi.setSystemTime(new Date("2026-12-14T09:02:00Z"));
    for (let attempt = 2; attempt <= 10; attempt++) await mint(good);

    vi.setSystemTime(new Date("2026-12-14T09:03:00Z"));

    expect((await mint(good)).status).toBe(200);
  });

  it("counts requests with no email by the client's address", async () => {
    for (let attempt = 1; attempt <= 10; attempt++)
      await postJson("/api/v1/auth/native_token", {}, { "cf-connecting-ip": "203.0.113.9" });

    const sameAddress = await postJson("/api/v1/auth/native_token", {}, { "cf-connecting-ip": "203.0.113.9" });
    const otherAddress = await postJson("/api/v1/auth/native_token", {}, { "cf-connecting-ip": "203.0.113.10" });

    expect([sameAddress.status, otherAddress.status]).toEqual([429, 401]);
  });
});
