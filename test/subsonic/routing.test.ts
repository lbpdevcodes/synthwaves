import { beforeEach, describe, expect, it } from "vitest";
import { resetLibrary } from "../support/library";
import { exports } from "cloudflare:workers";
import { createListener, LISTENER, subsonicResponse } from "../support/subsonic";

beforeEach(async () => {
  await resetLibrary();
  await createListener();
});

describe("Subsonic routing", () => {
  it("answers 404 for a name Subsonic doesn't have, even one every JavaScript object has", async () => {
    for (const method of ["getNothing", "constructor", "toString", "hasOwnProperty", "__proto__", "valueOf"]) {
      const response = await subsonicResponse(method, { f: "json" });

      expect([method, response.status]).toEqual([method, 404]);
    }
  });

  // Rails parses params while it authenticates, so these are a 400 before the password is checked.
  it("answers 400 for a key sent both plain and with brackets", async () => {
    const response = await subsonicResponse("getFolders", [
      ["videoId", "1"],
      ["videoId[]", "2"],
    ]);

    expect(response.status).toBe(400);
    expect(await response.text()).toBe("Bad Request");
  });

  it("answers 400 for a form body that isn't URL-encoded UTF-8", async () => {
    const response = await exports.default.fetch(
      `http://localhost/rest/ping?u=${encodeURIComponent(LISTENER.email)}&p=${LISTENER.subsonicPassword}`,
      { method: "POST", body: "name=%zz", headers: { "content-type": "application/x-www-form-urlencoded" } },
    );

    expect(response.status).toBe(400);
  });

  it("answers 400 for a query string that isn't URL-encoded UTF-8", async () => {
    const response = await exports.default.fetch("http://localhost/rest/ping?u=nobody&p=x&name=%ff");

    expect(response.status).toBe(400);
  });
});
