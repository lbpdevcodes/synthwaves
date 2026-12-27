import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAlbum, createArtist, createTrack, createUser, recordPlay, resetLibrary } from "../support/library";
import { getJson, sendJson } from "../support/rest";
import { createListener } from "../support/subsonic";

beforeEach(resetLibrary);

describe("GET /api/v1/play_histories", () => {
  it("lists the user's plays, latest first, each with its track's album and artist", async () => {
    const listener = await createListener();
    const burial = await createArtist(listener, "Burial");
    const untrue = await createAlbum(listener, burial, "Untrue");
    const archangel = await createTrack(listener, untrue, burial, "Archangel", { duration: 238.5 });
    const nearDark = await createTrack(listener, untrue, burial, "Near Dark");
    const first = await recordPlay(listener, archangel, "2026-11-01 22:00:00.125000");
    await recordPlay(listener, nearDark, "2026-11-02 22:00:00.000000");
    const stranger = await createUser("stranger@example.com", "secret");
    await recordPlay(stranger, archangel, "2026-11-09 22:00:00.000000");

    const { status, body } = await getJson("/api/v1/play_histories");

    expect(status).toBe(200);
    expect(body.play_histories.map((play: { track: { title: string } }) => play.track.title)).toEqual([
      "Near Dark",
      "Archangel",
    ]);
    expect(JSON.stringify(body.play_histories[1])).toBe(
      JSON.stringify({
        id: first,
        played_at: "2026-11-01T22:00:00.125Z",
        track: {
          id: archangel,
          album: { id: untrue, title: "Untrue" },
          artist: { id: burial, name: "Burial" },
          duration: 238.5,
          title: "Archangel",
        },
      }),
    );
    expect(body.pagination).toEqual({ page: 1, per_page: 24, total_pages: 1, total_count: 2 });
  });
});

describe("POST /api/v1/play_histories", () => {
  afterEach(() => vi.useRealTimers());

  it("records a play of the user's track, now, and answers it", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-15T12:00:00.250Z"));
    const listener = await createListener();
    const burial = await createArtist(listener, "Burial");
    const untrue = await createAlbum(listener, burial, "Untrue");
    const archangel = await createTrack(listener, untrue, burial, "Archangel", { duration: 238.5 });

    const { status, body } = await sendJson("POST", "/api/v1/play_histories", { track_id: archangel });

    expect(status).toBe(201);
    expect(body).toEqual({
      id: body.id,
      played_at: "2026-12-15T12:00:00.250Z",
      track: {
        id: archangel,
        album: { id: untrue, title: "Untrue" },
        artist: { id: burial, name: "Burial" },
        duration: 238.5,
        title: "Archangel",
      },
    });
    expect(await env.DB.prepare("SELECT * FROM play_histories").all()).toMatchObject({
      results: [
        {
          id: body.id,
          user_id: listener,
          track_id: archangel,
          played_at: "2026-12-15 12:00:00.250000",
          created_at: "2026-12-15 12:00:00.250000",
          updated_at: "2026-12-15 12:00:00.250000",
        },
      ],
    });
  });

  it("reads a param from the query string over the body, as Rails merges them", async () => {
    const listener = await createListener();
    const burial = await createArtist(listener, "Burial");
    const untrue = await createAlbum(listener, burial, "Untrue");
    const archangel = await createTrack(listener, untrue, burial, "Archangel");
    const nearDark = await createTrack(listener, untrue, burial, "Near Dark");

    const { body } = await sendJson("POST", `/api/v1/play_histories?track_id=${archangel}`, { track_id: nearDark });

    expect(body.track.id).toBe(archangel);
  });

  it("answers 404 for another user's track, an unknown one or none, recording nothing", async () => {
    await createListener();
    const stranger = await createUser("stranger@example.com", "secret");
    const theirArtist = await createArtist(stranger, "Someone");
    const theirs = await createTrack(stranger, await createAlbum(stranger, theirArtist, "Theirs"), theirArtist, "x");

    for (const body of [{ track_id: theirs }, { track_id: 999999 }, { track_id: "abc" }, {}])
      expect(await sendJson("POST", "/api/v1/play_histories", body)).toEqual({
        status: 404,
        type: "application/json; charset=utf-8",
        body: { error: "Track not found" },
      });
    expect(await env.DB.prepare("SELECT count(*) AS n FROM play_histories").first("n")).toBe(0);
  });
});
