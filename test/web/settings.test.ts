import { env } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { createUser, resetLibrary } from "../support/library";
import { createApiKey } from "../support/rest";
import { LISTENER } from "../support/subsonic";
import { cookieFrom, createVisitor, open, PASSWORD, signedIn, submit } from "../support/web";

let listener: number;
let cookie: string;

beforeEach(async () => {
  await resetLibrary();
  listener = await createVisitor();
  cookie = await signedIn();
});

const page = async () => (await open("/settings", cookie)).text();
const send = (path: string, fields: Record<string, string> = {}) => submit(path, fields, { cookie });
const keys = async () =>
  (await env.DB.prepare(`SELECT id, name, client_id, user_id FROM api_keys`).all<Record<string, unknown>>()).results;
const subsonicPassword = () =>
  env.DB.prepare(`SELECT subsonic_password FROM users WHERE id = ?`).bind(listener).first<string>("subsonic_password");

describe("GET /settings", () => {
  it("sends a visitor who isn't signed in to the sign-in page", async () => {
    const response = await open("/settings");

    expect([response.status, response.headers.get("location")]).toEqual([302, "/session/new"]);
  });

  it("says who is signed in, and what a Subsonic app needs to connect", async () => {
    const text = await page();

    expect(text).toContain(LISTENER.email);
    expect(text).toContain("https://example.com");
    expect(text).toContain(LISTENER.subsonicPassword);
  });

  it("is kept by no cache, since it shows a password", async () => {
    expect((await open("/settings", cookie)).headers.get("cache-control")).toBe("no-store");
  });

  it("lists the visitor's API keys, and nobody else's", async () => {
    await createApiKey(listener, { clientId: "bc_mine" });
    await createApiKey(await createUser("someone@example.com", "x"), { clientId: "bc_theirs" });

    const text = await page();

    expect(text).toContain("bc_mine");
    expect(text).not.toContain("bc_theirs");
  });
});

describe("an API key", () => {
  const shown = (text: string, name: string) => new RegExp(`id="${name}"[^>]*>([^<]+)<`).exec(text)?.[1] ?? "";

  it("is made with a name, and its secret, shown once, signs in", async () => {
    const response = await send("/settings/api_keys", { name: "Laptop" });
    const text = await response.text();
    const [clientId, secret] = [shown(text, "client-id"), shown(text, "secret-key")];

    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await keys()).toEqual([expect.objectContaining({ name: "Laptop", client_id: clientId, user_id: listener })]);
    expect(clientId).toMatch(/^bc_[0-9a-f]{32}$/);
    expect(await page()).not.toContain(secret);
    const token = await exports.default.fetch("https://example.com/api/v1/auth/token", {
      method: "POST",
      body: new URLSearchParams({ client_id: clientId, secret_key: secret }),
    });
    expect(token.status).toBe(200);
  });

  it("needs a name", async () => {
    const response = await send("/settings/api_keys", { name: "  " });

    expect(response.status).toBe(422);
    expect(await response.text()).toContain("Give the key a name.");
    expect(await keys()).toEqual([]);
  });

  it("is revoked, so its secret stops working", async () => {
    const { clientId, secret } = await createApiKey(listener);
    const [key] = await keys();

    const response = await send(`/settings/api_keys/${key!.id as number}/revoke`);

    expect([response.status, response.headers.get("location")]).toEqual([303, "/settings"]);
    expect(await keys()).toEqual([]);
    const token = await exports.default.fetch("https://example.com/api/v1/auth/token", {
      method: "POST",
      body: new URLSearchParams({ client_id: clientId, secret_key: secret }),
    });
    expect(token.status).toBe(401);
  });

  it("stays when someone else asks to revoke it", async () => {
    await createApiKey(await createUser("someone@example.com", "x"));
    const [theirs] = await keys();

    await send(`/settings/api_keys/${theirs!.id as number}/revoke`);

    expect(await keys()).toHaveLength(1);
  });
});

describe("the Subsonic password", () => {
  it("changes to the one typed", async () => {
    const response = await send("/settings/subsonic_password", { subsonic_password: "tape deck 84" });

    expect([response.status, response.headers.get("location")]).toEqual([303, "/settings"]);
    expect(await subsonicPassword()).toBe("tape deck 84");
  });

  it("is made up when none is typed", async () => {
    await send("/settings/subsonic_password", { subsonic_password: "" });

    expect(await subsonicPassword()).toMatch(/^[0-9a-f]{32}$/);
    expect(await subsonicPassword()).not.toBe(LISTENER.subsonicPassword);
  });

  it("isn't changed to one that is easy to guess", async () => {
    const response = await send("/settings/subsonic_password", { subsonic_password: "short" });

    expect(response.status).toBe(422);
    expect(await subsonicPassword()).toBe(LISTENER.subsonicPassword);
  });
});

describe("the account's password", () => {
  const change = (fields: Record<string, string> = {}) =>
    send("/settings/password", {
      current_password: PASSWORD,
      password: "battery staple",
      password_again: "battery staple",
      ...fields,
    });
  const signInWith = async (password: string) =>
    (await submit("/session", { email_address: LISTENER.email, password })).status;

  it("changes, and the old one stops working", async () => {
    const response = await change();

    expect([response.status, response.headers.get("location")]).toEqual([303, "/settings"]);
    expect([await signInWith(PASSWORD), await signInWith("battery staple")]).toEqual([422, 303]);
  });

  it("signs out every other browser, and keeps this one", async () => {
    const elsewhere = cookieFrom(
      await submit("/session", { email_address: LISTENER.email, password: PASSWORD }),
      "session_id",
    );

    await change();

    expect((await open("/settings", elsewhere)).status).toBe(302);
    expect((await open("/settings", cookie)).status).toBe(200);
  });

  it.each([
    ["the current one is wrong", { current_password: "wrong" }, "That isn't your current password."],
    ["the new ones differ", { password_again: "something else" }, "The two passwords are different."],
  ])("stays when %s", async (_, fields, reason) => {
    const response = await change(fields);

    expect(response.status).toBe(422);
    expect((await response.text()).replaceAll("&#39;", "'")).toContain(reason);
    expect(await signInWith(PASSWORD)).toBe(303);
  });
});

it("refuses a settings form posted from another site", async () => {
  const headers = { origin: "https://elsewhere.example" };

  for (const path of ["/settings/api_keys", "/settings/subsonic_password", "/settings/password"])
    expect((await submit(path, { name: "Laptop" }, { cookie, headers })).status).toBe(403);
  expect(await keys()).toEqual([]);
});

it("changes nothing for a visitor who isn't signed in", async () => {
  expect((await submit("/settings/api_keys", { name: "Laptop" })).status).toBe(302);
  expect(await keys()).toEqual([]);
});

it("answers the old profile address with the settings", async () => {
  const response = await open("/profile", cookie);

  expect([response.status, response.headers.get("location")]).toEqual([302, "/settings"]);
});
