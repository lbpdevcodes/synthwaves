import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { createAlbum, createArtist, createPlaylist, createTrack, resetLibrary } from "../support/library";
import { bearer, listenerToken, rest, sendForm, sendJson } from "../support/rest";
import { createListener, LISTENER } from "../support/subsonic";

let listener: number;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
});

describe("GET /api/v1/me", () => {
  it("answers the profile with the user's library counts, as ProfileSerializer draws it", async () => {
    await env.DB.prepare("UPDATE users SET name = 'Leo', created_at = '2025-03-04 05:06:07.891234'").run();
    const artist = await createArtist(listener, "Burial");
    const album = await createAlbum(listener, artist, "Untrue");
    await createTrack(listener, album, artist, "Archangel");
    await createTrack(listener, album, artist, "Near Dark");
    await createPlaylist(listener, "Night drive");

    const response = await rest("/api/v1/me", bearer(await listenerToken()));

    expect(response.headers.get("content-type")).toBe("application/json; charset=utf-8");
    expect(await response.text()).toBe(
      JSON.stringify({
        id: listener,
        created_at: "2025-03-04T05:06:07.891Z",
        email_address: LISTENER.email,
        name: "Leo",
        stats: { artists_count: 1, albums_count: 1, tracks_count: 2, playlists_count: 1 },
        theme: "synthwave",
      }),
    );
  });
});

describe("PATCH and PUT /api/v1/me", () => {
  const LONG_AGO = "2026-01-01 00:00:00.000000";
  const user = () => env.DB.prepare("SELECT name, updated_at FROM users").first<Record<string, unknown>>();

  beforeEach(() => env.DB.prepare("UPDATE users SET name = 'Leo', updated_at = ?").bind(LONG_AGO).run());

  it("renames the user and answers the profile", async () => {
    const { status, body } = await sendJson("PATCH", "/api/v1/me", { name: "Leo P" });

    expect([status, body.name, body.email_address]).toEqual([200, "Leo P", LISTENER.email]);
    expect(await user()).toEqual({ name: "Leo P", updated_at: expect.not.stringMatching(LONG_AGO) });
  });

  it("takes the name from a form by PUT, cast as a string attribute casts it", async () => {
    await sendForm("PUT", "/api/v1/me", [["name", "Leo Form"]]);
    expect((await user())!.name).toBe("Leo Form");

    await sendJson("PATCH", "/api/v1/me", { name: 5 });
    expect((await user())!.name).toBe("5");

    await sendJson("PATCH", "/api/v1/me", { name: null });
    expect((await user())!.name).toBe(null);
  });

  it("writes nothing without a name, for a name that is a list, or for the same name", async () => {
    for (const body of [{}, { name: ["x"] }, { name: "Leo" }]) {
      const { status } = await sendJson("PATCH", "/api/v1/me", body);
      expect(status).toBe(200);
    }

    expect(await user()).toEqual({ name: "Leo", updated_at: LONG_AGO });
  });
});
