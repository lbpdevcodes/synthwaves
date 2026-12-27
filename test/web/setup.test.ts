import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { resetLibrary } from "../support/library";
import { createListener } from "../support/subsonic";
import { cookieFrom, open, submit } from "../support/web";

const OWNER = {
  code: "open sesame",
  email_address: " Owner@Example.com ",
  password: "correct horse",
  password_again: "correct horse",
};
const set = { SETUP_CODE: "open sesame" };

beforeEach(resetLibrary);

const users = async () =>
  (await env.DB.prepare(`SELECT email_address, subsonic_password FROM users`).all<Record<string, string>>()).results;
const finish = (fields: Partial<typeof OWNER> = {}, vars: Partial<Env> = set, headers?: Record<string, string>) =>
  submit("/setup", { ...OWNER, ...fields }, { vars, headers });

describe("a library nobody has an account on", () => {
  it("leads a visitor from the sign-in page to setup", async () => {
    const response = await open("/session/new");

    expect([response.status, response.headers.get("location")]).toEqual([302, "/setup"]);
  });

  it("asks for the setup code, an email address and a password", async () => {
    const response = await open("/setup", undefined, {}, set);
    const page = await response.text();

    expect(response.status).toBe(200);
    for (const name of Object.keys(OWNER)) expect(page).toContain(`name="${name}"`);
  });

  it("says where to set a code when there is none, and takes no account", async () => {
    const page = await (await open("/setup", undefined, {}, { SETUP_CODE: "" })).text();
    const answer = await finish({ code: "" }, { SETUP_CODE: "" });

    expect(page).toContain("SETUP_CODE");
    expect(page).not.toContain("<form");
    expect(answer.status).toBe(403);
    expect(await users()).toEqual([]);
  });

  it("makes the account, signs it in and opens the library", async () => {
    const response = await finish();

    expect([response.status, response.headers.get("location")]).toEqual([303, "/"]);
    expect(await users()).toEqual([
      { email_address: "owner@example.com", subsonic_password: expect.stringMatching(/^[0-9a-f]{32}$/) },
    ]);
    expect((await open("/", cookieFrom(response, "session_id"))).status).toBe(200);
  });

  it("lets the new account sign in with its password", async () => {
    await finish();

    const response = await submit("/session", { email_address: "owner@example.com", password: "correct horse" });

    expect(response.status).toBe(303);
  });

  it.each([
    ["a wrong code", { code: "sesame" }, "That isn't the setup code."],
    ["no email address", { email_address: "owner" }, "Enter an email address."],
    ["a short password", { password: "short", password_again: "short" }, "Use a password of at least 8 characters."],
    ["a password too long to keep whole", { password: "é".repeat(37) }, "Use a password of at most 72 bytes."],
    ["two passwords that differ", { password_again: "wrong horse" }, "The two passwords are different."],
  ])("refuses %s, keeping the email address typed", async (_, fields, reason) => {
    const response = await finish(fields);
    const page = await response.text();

    expect(response.status).toBe(422);
    expect(page.replaceAll("&#39;", "'")).toContain(reason);
    expect(page).toContain(`value="${(fields as Partial<typeof OWNER>).email_address ?? OWNER.email_address}"`);
    expect(page).not.toContain("correct horse");
    expect(await users()).toEqual([]);
  });

  it("allows 10 tries at the code in 3 minutes from one address", async () => {
    const from = { "cf-connecting-ip": "198.51.100.7" };
    for (let i = 0; i < 10; i++) await finish({ code: "guess" }, set, from);

    expect((await finish({}, set, from)).status).toBe(429);
    expect(await users()).toEqual([]);
  });

  it("refuses a form posted from another site", async () => {
    expect((await finish({}, set, { origin: "https://elsewhere.example" })).status).toBe(403);
  });
});

describe("a library that has its account", () => {
  beforeEach(async () => void (await createListener()));

  it("sends anyone who opens setup to the sign-in page", async () => {
    const response = await open("/setup", undefined, {}, set);

    expect([response.status, response.headers.get("location")]).toEqual([302, "/session/new"]);
  });

  it("makes no second account, even with the code", async () => {
    const response = await finish();

    expect([response.status, response.headers.get("location")]).toEqual([302, "/session/new"]);
    expect(await users()).toHaveLength(1);
  });

  it("draws the sign-in page as usual", async () => {
    expect((await open("/session/new")).status).toBe(200);
  });
});

it("makes one account when two people finish setup at once", async () => {
  await Promise.all([finish(), finish({ email_address: "other@example.com" })]);

  expect(await users()).toHaveLength(1);
});
