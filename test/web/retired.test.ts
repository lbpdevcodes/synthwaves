import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

describe("addresses only the retired apps used", () => {
  it.each([
    ["GET", "/appcast.xml"],
    ["GET", "/releases/synthwaves.fm-1.2.dmg"],
    ["GET", "/turbo-native/path-configuration"],
    ["GET", "/turbo-native/path-configuration.json"],
  ])("answers 404 to %s %s", async (method, path) => {
    const response = await exports.default.fetch(`https://example.com${path}`, { method, redirect: "manual" });

    expect(response.status).toBe(404);
  });
});
