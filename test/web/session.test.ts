import { exports } from "cloudflare:workers";
import { env } from "cloudflare:test";
import bcrypt from "bcryptjs";
import { beforeEach, describe, expect, it } from "vitest";
import { resetLibrary } from "../support/library";
import { createListener, LISTENER } from "../support/subsonic";

const PASSWORD = "correct horse";
const ORIGIN = "https://example.com";

let listener: number;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
  await env.DB.prepare(`UPDATE users SET password_digest = ? WHERE id = ?`)
    .bind(bcrypt.hashSync(PASSWORD, 4), listener)
    .run();
});

const visit = (path: string, init: RequestInit = {}) =>
  exports.default.fetch(`${ORIGIN}${path}`, { redirect: "manual", ...init });

const submit = (path: string, fields: Record<string, string>, headers: Record<string, string> = {}) =>
  visit(path, {
    method: "POST",
    headers: { origin: ORIGIN, "content-type": "application/x-www-form-urlencoded", ...headers },
    body: new URLSearchParams(fields).toString(),
  });

const signIn = (email = LISTENER.email, password = PASSWORD, headers: Record<string, string> = {}) =>
  submit("/session", { email_address: email, password }, headers);

// The cookie a response sets, as a browser would send it back.
const cookieFrom = (response: Response) => response.headers.get("set-cookie")!.split(";")[0]!;

async function signedInCookie() {
  return cookieFrom(await signIn());
}

describe("GET /session/new", () => {
  it("draws the email and password form, with Turbo loaded for Hotwire Native", async () => {
    const response = await visit("/session/new");
    const page = await response.text();

    expect([response.status, response.headers.get("content-type")]).toEqual([200, "text/html; charset=UTF-8"]);
    expect(page.startsWith("<!DOCTYPE html>")).toBe(true);
    expect(page).toContain('<form method="post" action="/session"');
    expect(page).toContain('name="email_address"');
    expect(page).toContain('name="password"');
    expect(page).toMatch(/<script type="module" src="\/assets\/turbo\.min\.js">/);
  });
});

describe("POST /session", () => {
  it("signs in with the email, however it is cased and spaced, and lands on the profile", async () => {
    const response = await signIn(`  ${LISTENER.email.toUpperCase()} `, PASSWORD, {
      "user-agent": "Hotwire Native iOS",
      "cf-connecting-ip": "203.0.113.9",
    });

    expect([response.status, response.headers.get("location")]).toEqual([303, "/profile"]);
    expect(response.headers.get("set-cookie")).toMatch(
      /^session_id=.+; Max-Age=\d+; Path=\/; HttpOnly; Secure; SameSite=Lax$/,
    );
    const sessions = await env.DB.prepare(`SELECT user_id, user_agent, ip_address FROM sessions`).all();
    expect(sessions.results).toEqual([
      { user_id: listener, user_agent: "Hotwire Native iOS", ip_address: "203.0.113.9" },
    ]);
  });

  it("refuses a wrong password on the form, keeping the email", async () => {
    const response = await signIn(LISTENER.email, "wrong");
    const page = await response.text();

    expect([response.status, response.headers.get("set-cookie")]).toEqual([422, null]);
    expect(page).toContain("Try another email address or password.");
    expect(page).toContain(`value="${LISTENER.email}"`);
  });

  it("refuses an unknown email and a blank password", async () => {
    expect((await signIn("nobody@example.com")).status).toBe(422);
    expect((await signIn(LISTENER.email, "")).status).toBe(422);
  });

  it("refuses a form posted from another site", async () => {
    const response = await signIn(LISTENER.email, PASSWORD, { origin: "https://elsewhere.example" });

    expect([response.status, response.headers.get("set-cookie")]).toEqual([403, null]);
  });

  it("allows 10 tries in 3 minutes from one address", async () => {
    const from = { "cf-connecting-ip": "198.51.100.7" };
    for (let i = 0; i < 10; i++) await signIn(LISTENER.email, "wrong", from);

    const response = await signIn(LISTENER.email, PASSWORD, from);

    expect([response.status, response.headers.get("set-cookie")]).toEqual([429, null]);
    expect(await response.text()).toContain("Try again later.");
  });
});

describe("GET /profile", () => {
  it("sends a visitor who isn't signed in to the login page", async () => {
    const response = await visit("/profile");

    expect([response.status, response.headers.get("location")]).toEqual([302, "/session/new"]);
  });

  it("says who is signed in, with a Sign out button", async () => {
    const response = await visit("/profile", { headers: { cookie: await signedInCookie() } });
    const page = await response.text();

    expect(response.status).toBe(200);
    expect(page).toContain(`Signed in as ${LISTENER.email}`);
    expect(page).toContain('<input type="hidden" name="_method" value="delete"');
  });

  it("refuses a cookie it didn't sign", async () => {
    const response = await visit("/profile", { headers: { cookie: "session_id=1" } });

    expect(response.status).toBe(302);
  });
});

describe("DELETE /session", () => {
  it("signs out, so the cookie no longer opens the profile", async () => {
    const cookie = await signedInCookie();

    const response = await submit("/session", { _method: "delete" }, { cookie });

    expect([response.status, response.headers.get("location")]).toEqual([303, "/session/new"]);
    expect(response.headers.get("set-cookie")).toMatch(/^session_id=; Max-Age=0; Path=\//);
    expect((await visit("/profile", { headers: { cookie } })).status).toBe(302);
    expect(await env.DB.prepare(`SELECT COUNT(*) AS n FROM sessions`).first("n")).toBe(0);
  });
});

describe("GET /api/v1/native/credentials", () => {
  it("answers the signed-in account's Subsonic credentials", async () => {
    const response = await visit("/api/v1/native/credentials", { headers: { cookie: await signedInCookie() } });

    expect([response.status, await response.json()]).toEqual([
      200,
      { email: LISTENER.email, subsonic_password: LISTENER.subsonicPassword, theme: "synthwave" },
    ]);
  });

  it("sends a request without a session to the login page", async () => {
    const response = await visit("/api/v1/native/credentials");

    expect([response.status, response.headers.get("location")]).toEqual([302, "/session/new"]);
  });
});

describe("the pages the apps read besides", () => {
  it("answers /up with 200, as the apps check before they connect", async () => {
    const response = await visit("/up");

    expect([response.status, await response.text()]).toEqual([
      200,
      '<!DOCTYPE html><html><body style="background-color: green"></body></html>',
    ]);
  });

  it("serves the Hotwire Native path configuration, with or without .json", async () => {
    const configuration = { settings: {}, rules: [{ patterns: [".*"], properties: { context: "default" } }] };

    for (const path of ["/turbo-native/path-configuration.json", "/turbo-native/path-configuration"]) {
      const response = await visit(path);
      expect([response.status, await response.json()]).toEqual([200, configuration]);
    }
  });
});
