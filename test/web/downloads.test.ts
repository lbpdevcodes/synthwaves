import { exports } from "cloudflare:workers";
import { expect, it } from "vitest";

it.each(["/download", "/download/mac", "/download/windows", "/download/linux"])(
  "leads from %s to the desktop app's latest release",
  async (path) => {
    const response = await exports.default.fetch(`https://example.com${path}`, { redirect: "manual" });

    expect([response.status, response.headers.get("location")]).toEqual([
      302,
      "https://github.com/lbpdevcodes/synthwaves-desktop/releases/latest",
    ]);
  },
);
