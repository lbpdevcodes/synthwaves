import { beforeEach, describe, expect, it } from "vitest";
import { resetLibrary } from "../support/library";
import { createListener, LISTENER, subsonicJson } from "../support/subsonic";

beforeEach(async () => {
  await resetLibrary();
  await createListener();
});

describe("Subsonic getLicense", () => {
  it("answers a valid license for the signed-in user's email", async () => {
    const body = await subsonicJson("getLicense");

    expect(body.status).toBe("ok");
    expect(body.license).toEqual({ valid: true, email: LISTENER.email });
  });
});

describe("Subsonic getMusicFolders", () => {
  it("answers the one Music folder, with a numeric id", async () => {
    const body = await subsonicJson("getMusicFolders");

    expect(body.musicFolders).toEqual({ musicFolder: [{ id: 1, name: "Music" }] });
  });
});
