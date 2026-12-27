import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

// Rails runs with force_ssl (FORCE_SSL in config/deploy.yml): ActionDispatch::SSL, with the 8.2 defaults.
const HSTS = "max-age=63072000; includeSubDomains";
// The Worker's own fetch follows a redirect unless told not to.
const MANUAL = { redirect: "manual" } as const;

describe("force_ssl", () => {
  it("sends a plain-HTTP GET to the same path over HTTPS, for good", async () => {
    const response = await exports.default.fetch("http://synthwaves.fm/session/new?from=car", MANUAL);

    expect(response.status).toBe(301);
    expect(response.headers.get("location")).toBe("https://synthwaves.fm/session/new?from=car");
  });

  it("sends any other plain-HTTP method on with a 308, so it is sent again as it was", async () => {
    const response = await exports.default.fetch("http://synthwaves.fm/rest/ping.view", {
      ...MANUAL,
      method: "POST",
    });

    expect(response.status).toBe(308);
    expect(response.headers.get("location")).toBe("https://synthwaves.fm/rest/ping.view");
  });

  it("tells a browser to keep to HTTPS, subdomains included", async () => {
    const response = await exports.default.fetch("https://synthwaves.fm/session/new");

    expect(response.status).toBe(200);
    expect(response.headers.get("strict-transport-security")).toBe(HSTS);
  });

  it("leaves plain HTTP alone on a loopback host, as wrangler dev and parity use", async () => {
    for (const origin of ["http://localhost", "http://127.0.0.1:8787", "http://[::1]:8787"]) {
      const response = await exports.default.fetch(`${origin}/session/new`);

      expect(response.status, origin).toBe(200);
      expect(response.headers.get("strict-transport-security"), origin).toBeNull();
    }
  });
});
