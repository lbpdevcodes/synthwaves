import { env } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";

const EMAIL = "listener@example.com";
const SUBSONIC_PASSWORD = "0123456789abcdef0123456789abcdef";
const SALT = "c19b2d";

const OK = {
  "subsonic-response": {
    status: "ok",
    version: "1.16.1",
    type: "synthwaves.fm",
    serverVersion: "0.1.0",
    openSubsonic: true,
  },
};

const WRONG_CREDENTIALS = {
  "subsonic-response": {
    status: "failed",
    version: "1.16.1",
    type: "synthwaves.fm",
    error: { code: 40, message: "Wrong username or password" },
  },
};

// Byte for byte what Rails' Builder::XmlMarkup renders for the ok envelope.
const OK_XML =
  '<?xml version="1.0" encoding="UTF-8"?>' +
  '<subsonic-response status="ok" version="1.16.1" type="synthwaves.fm" serverVersion="0.1.0" openSubsonic="true"></subsonic-response>';

const md5 = (text: string) => createHash("md5").update(text).digest("hex");

const tokenAuth = (password = SUBSONIC_PASSWORD, email = EMAIL) =>
  `u=${encodeURIComponent(email)}&t=${md5(password + SALT)}&s=${SALT}`;

const get = (path: string) => exports.default.fetch(`https://example.com${path}`);

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM users").run();
  await env.DB.prepare(
    "INSERT INTO users (email_address, password_digest, created_at, updated_at, subsonic_password) VALUES (?, 'digest', datetime('now'), datetime('now'), ?)",
  )
    .bind(EMAIL, SUBSONIC_PASSWORD)
    .run();
});

describe("Subsonic ping", () => {
  it("answers ok in JSON for a valid MD5 token", async () => {
    const response = await get(`/rest/ping?f=json&${tokenAuth()}`);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/json; charset=utf-8");
    expect(await response.json()).toEqual(OK);
  });

  it("answers ok in XML when the format isn't json", async () => {
    const response = await get(`/rest/ping?${tokenAuth()}`);

    expect(response.headers.get("content-type")).toBe("application/xml; charset=utf-8");
    expect(await response.text()).toBe(OK_XML);
  });

  it("answers error 40 with HTTP 200 for a token made from the wrong password", async () => {
    const response = await get(`/rest/ping?f=json&${tokenAuth("not-the-password")}`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(WRONG_CREDENTIALS);
  });

  it("answers error 40 for an unknown user", async () => {
    const response = await get(`/rest/ping?f=json&${tokenAuth(SUBSONIC_PASSWORD, "nobody@example.com")}`);

    expect(await response.json()).toEqual(WRONG_CREDENTIALS);
  });

  it("finds the user by an email with stray spaces and capitals, as Rails' normalizes does", async () => {
    const response = await get(`/rest/ping?f=json&${tokenAuth(SUBSONIC_PASSWORD, "  Listener@Example.COM ")}`);

    expect(await response.json()).toEqual(OK);
  });

  it("answers error 40 when no credentials are sent", async () => {
    const response = await get("/rest/ping?f=json");

    expect(await response.json()).toEqual(WRONG_CREDENTIALS);
  });

  it("accepts the plaintext password in p", async () => {
    const response = await get(`/rest/ping?f=json&u=${encodeURIComponent(EMAIL)}&p=${SUBSONIC_PASSWORD}`);

    expect(await response.json()).toEqual(OK);
  });

  it("accepts the password hex-encoded after enc:", async () => {
    const hex = Buffer.from(SUBSONIC_PASSWORD).toString("hex");
    const response = await get(`/rest/ping?f=json&u=${encodeURIComponent(EMAIL)}&p=enc:${hex}`);

    expect(await response.json()).toEqual(OK);
  });

  it.each(["/api/rest/ping", "/rest/ping.view", "/api/rest/ping.view"])("answers ok at %s", async (path) => {
    const response = await get(`${path}?f=json&${tokenAuth()}`);

    expect(await response.json()).toEqual(OK);
  });

  it("reads the credentials from a form-encoded POST body", async () => {
    const response = await exports.default.fetch("https://example.com/rest/ping", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: `f=json&${tokenAuth()}`,
    });

    expect(await response.json()).toEqual(OK);
  });
});
