import { exports } from "cloudflare:workers";
import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";

describe("addresses only the retired apps used", () => {
  beforeEach(async () => {
    for (const name of ["appcast.xml", "synthwaves.fm-1.2.dmg"]) await env.RELEASES.put(name, "the old app");
  });

  it.each([
    ["GET", "/appcast.xml"],
    ["GET", "/releases/synthwaves.fm-1.2.dmg"],
    ["GET", "/turbo-native/path-configuration"],
    ["GET", "/turbo-native/path-configuration.json"],
    ["GET", "/api/v1/native/credentials"],
    ["POST", "/api/v1/auth/native_token"],
  ])("answers 404 to %s %s", async (method, path) => {
    const response = await exports.default.fetch(`https://example.com${path}`, { method, redirect: "manual" });

    expect(response.status).toBe(404);
  });
});
