import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { createAlbum, createArtist, createTrack, createUser, favorite, resetLibrary } from "../support/library";
import { getJson, sendJson } from "../support/rest";
import { createListener } from "../support/subsonic";

let listener: number;
let burial: number;
let untrue: number;
let archangel: number;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
  burial = await createArtist(listener, "Burial");
  untrue = await createAlbum(listener, burial, "Untrue");
  archangel = await createTrack(listener, untrue, burial, "Archangel");
});

const at = (day: number) => `2026-11-${String(day).padStart(2, "0")} 10:00:00.750000`;

const kinds = (body: { favorites: { favorable_type: string }[] }) =>
  body.favorites.map((favorite) => favorite.favorable_type);

describe("GET /api/v1/favorites", () => {
  it("lists the user's favorites newest first, each with what it favors", async () => {
    const onArtist = await favorite(listener, "Artist", burial, at(1));
    const onAlbum = await favorite(listener, "Album", untrue, at(2));
    const onTrack = await favorite(listener, "Track", archangel, at(3));
    const stranger = await createUser("stranger@example.com", "secret");
    await favorite(stranger, "Artist", burial, at(9));

    const { status, body } = await getJson("/api/v1/favorites");

    expect(status).toBe(200);
    expect(JSON.stringify(body.favorites)).toBe(
      JSON.stringify([
        {
          id: onTrack,
          created_at: "2026-11-03T10:00:00.750Z",
          favorable: { id: archangel, title: "Archangel", artist: { name: "Burial" } },
          favorable_id: archangel,
          favorable_type: "Track",
        },
        {
          id: onAlbum,
          created_at: "2026-11-02T10:00:00.750Z",
          favorable: { id: untrue, title: "Untrue", artist: { name: "Burial" } },
          favorable_id: untrue,
          favorable_type: "Album",
        },
        {
          id: onArtist,
          created_at: "2026-11-01T10:00:00.750Z",
          favorable: { id: burial, name: "Burial" },
          favorable_id: burial,
          favorable_type: "Artist",
        },
      ]),
    );
    expect(body.pagination).toEqual({ page: 1, per_page: 24, total_pages: 1, total_count: 3 });
  });

  it("answers a favorite of any other kind with no favorable", async () => {
    await favorite(listener, "InternetRadioStation", 7, at(1));

    const { body } = await getJson("/api/v1/favorites");

    expect([body.favorites[0].favorable, body.favorites[0].favorable_type]).toEqual([null, "InternetRadioStation"]);
  });

  it("filters by a track, album or artist type, and ignores any other", async () => {
    await favorite(listener, "Artist", burial, at(1));
    await favorite(listener, "Album", untrue, at(2));
    await favorite(listener, "InternetRadioStation", 7, at(3));

    expect(kinds((await getJson("/api/v1/favorites?type=Album")).body)).toEqual(["Album"]);
    expect(kinds((await getJson("/api/v1/favorites?type=InternetRadioStation")).body)).toHaveLength(3);
    expect(kinds((await getJson("/api/v1/favorites?type=album")).body)).toHaveLength(3);
  });
});

const favoriteRows = async () =>
  (await env.DB.prepare("SELECT id, user_id, favorable_type, favorable_id FROM favorites ORDER BY id").all()).results;

describe("POST /api/v1/favorites", () => {
  it("favorites one of the user's tracks, albums or artists", async () => {
    const { status, body } = await sendJson("POST", "/api/v1/favorites", {
      favorable_type: "Track",
      favorable_id: archangel,
    });
    await sendJson("POST", "/api/v1/favorites", { favorable_type: "Album", favorable_id: untrue });
    await sendJson("POST", "/api/v1/favorites", { favorable_type: "Artist", favorable_id: String(burial) });

    expect(status).toBe(201);
    expect(Object.keys(body)).toEqual(["id", "created_at", "favorable", "favorable_id", "favorable_type"]);
    expect(body.favorable).toEqual({ id: archangel, title: "Archangel", artist: { name: "Burial" } });
    expect(await favoriteRows()).toEqual([
      { id: body.id, user_id: listener, favorable_type: "Track", favorable_id: archangel },
      { id: body.id + 1, user_id: listener, favorable_type: "Album", favorable_id: untrue },
      { id: body.id + 2, user_id: listener, favorable_type: "Artist", favorable_id: burial },
    ]);
  });

  it("answers 200 with the favorite that already exists", async () => {
    const existing = await favorite(listener, "Track", archangel, at(1));

    const { status, body } = await sendJson("POST", "/api/v1/favorites", {
      favorable_type: "Track",
      favorable_id: archangel,
    });

    expect([status, body.id, body.created_at, (await favoriteRows()).length]).toEqual([
      200,
      existing,
      "2026-11-01T10:00:00.750Z",
      1,
    ]);
  });

  it("refuses any other type with 422, and another user's or an unknown record with 404", async () => {
    const stranger = await createUser("stranger@example.com", "secret");
    const theirArtist = await createArtist(stranger, "Someone");

    for (const favorable_type of ["InternetRadioStation", "track", undefined])
      expect(await sendJson("POST", "/api/v1/favorites", { favorable_type, favorable_id: archangel })).toMatchObject({
        status: 422,
        body: { error: "favorable_type must be one of: Track, Album, Artist" },
      });
    for (const favorable_id of [theirArtist, 999999, "abc"])
      expect(await sendJson("POST", "/api/v1/favorites", { favorable_type: "Artist", favorable_id })).toMatchObject({
        status: 404,
        body: { error: "Not found" },
      });
    expect(await favoriteRows()).toEqual([]);
  });
});

describe("DELETE /api/v1/favorites/:id", () => {
  it("removes the user's favorite by its id", async () => {
    const onTrack = await favorite(listener, "Track", archangel, at(1));
    const kept = await favorite(listener, "Album", untrue, at(2));

    const answer = await sendJson("DELETE", `/api/v1/favorites/${onTrack}`);

    expect([answer.status, answer.body]).toEqual([204, null]);
    expect((await favoriteRows()).map((row) => row.id)).toEqual([kept]);
  });

  it("removes it by what it favors when the id is 0 or a type is given", async () => {
    const onTrack = await favorite(listener, "Track", archangel, at(1));
    await favorite(listener, "Album", untrue, at(2));

    await sendJson("DELETE", `/api/v1/favorites/0?favorable_type=Track&favorable_id=${archangel}`);
    await sendJson("DELETE", `/api/v1/favorites/${onTrack}?favorable_type=Album&favorable_id=${untrue}`);

    expect(await favoriteRows()).toEqual([]);
  });

  it("answers 404 for another user's favorite or one that doesn't exist", async () => {
    const stranger = await createUser("stranger@example.com", "secret");
    const theirs = await favorite(stranger, "Artist", burial, at(1));

    for (const path of [`/api/v1/favorites/${theirs}`, "/api/v1/favorites/999999", "/api/v1/favorites/0"])
      expect(await sendJson("DELETE", path)).toEqual({
        status: 404,
        type: "application/json; charset=utf-8",
        body: { error: "Not found" },
      });
    expect((await favoriteRows()).length).toBe(1);
  });
});
