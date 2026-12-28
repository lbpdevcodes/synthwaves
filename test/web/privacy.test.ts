import { beforeEach, describe, expect, it } from "vitest";
import { resetLibrary } from "../support/library";
import { createVisitor, open, signedIn } from "../support/web";

const ON = { LANDING_PAGE: "on" };

beforeEach(async () => {
  await resetLibrary();
  await createVisitor();
});

describe("the privacy page, on a site with a landing page", () => {
  it("is there for anyone, signed in or not", async () => {
    for (const cookie of [undefined, await signedIn()]) {
      const response = await open("/privacy", cookie, {}, ON);

      expect(response.status).toBe(200);
      expect(await response.text()).toContain("<h1>Privacy</h1>");
    }
  });

  it("is linked from the landing page", async () => {
    expect(await (await open("/", undefined, {}, ON)).text()).toContain('href="/privacy"');
  });
});

it("is not there on a self-hosted library, whose owner has their own to write", async () => {
  expect((await open("/privacy")).status).toBe(404);
});
