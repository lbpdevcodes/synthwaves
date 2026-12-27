import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAlbum, createArtist, createTrack, createUser, recordPlay, resetLibrary } from "../support/library";
import { getJson } from "../support/rest";
import { createListener } from "../support/subsonic";

let listener: number;
let burial: number;
let kode9: number;
let archangel: number;
let nearDark: number;
let sine: number;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T12:00:00.000Z"));
  await resetLibrary();
  listener = await createListener();
  burial = await createArtist(listener, "Burial");
  const untrue = await createAlbum(listener, burial, "Untrue", { genre: "Garage" });
  archangel = await createTrack(listener, untrue, burial, "Archangel", { duration: 240, file_size: 1000 });
  nearDark = await createTrack(listener, untrue, burial, "Near Dark", { duration: 200.5, file_size: 500 });
  kode9 = await createArtist(listener, "Kode9");
  sine = await createTrack(
    listener,
    await createAlbum(listener, kode9, "Memories", { genre: "Dubstep" }),
    kode9,
    "Sine",
    {
      duration: 100,
    },
  );
  const show = await createArtist(listener, "A Podcast", "podcast");
  await createTrack(listener, await createAlbum(listener, show, "Season 1", { genre: "Talk" }), show, "Pilot", {
    duration: 3600,
    file_size: 90000,
  });
});

afterEach(() => vi.useRealTimers());

const stats = async (query = "") => (await getJson(`/api/v1/stats${query}`)).body;

const counts = (size: number, at: Record<number, number>) => Array.from({ length: size }, (_, index) => at[index] ?? 0);

describe("GET /api/v1/stats", () => {
  it("sums up the user's music library and its eight biggest album genres", async () => {
    const stranger = await createUser("stranger@example.com", "secret");
    const theirArtist = await createArtist(stranger, "Someone");
    await createTrack(
      stranger,
      await createAlbum(stranger, theirArtist, "Theirs", { genre: "Garage" }),
      theirArtist,
      "x",
    );

    const { status, body } = await getJson("/api/v1/stats");

    expect(status).toBe(200);
    expect(Object.keys(body)).toEqual(["library", "listening"]);
    expect(JSON.stringify(body.library)).toBe(
      JSON.stringify({
        track_count: 3,
        album_count: 2,
        artist_count: 2,
        total_duration: 540.5,
        total_file_size: 1500,
        avg_track_duration: 540.5 / 3,
        top_genres: { Garage: 2, Dubstep: 1 },
      }),
    );
  });

  it("counts the last 30 days of plays by default: totals, tops and when they happened", async () => {
    await recordPlay(listener, archangel, "2026-12-14 22:30:00.000000");
    await recordPlay(listener, archangel, "2026-12-10 08:00:00.000000");
    await recordPlay(listener, nearDark, "2026-11-20 09:15:00.000000");
    await recordPlay(listener, sine, "2026-06-01 10:00:00.000000");
    const stranger = await createUser("stranger@example.com", "secret");
    await recordPlay(stranger, archangel, "2026-12-14 10:00:00.000000");

    const { listening } = await stats();

    expect(JSON.stringify(listening)).toBe(
      JSON.stringify({
        time_range: "month",
        total_plays: 3,
        total_listening_time: 680.5,
        current_streak: 1,
        longest_streak: 1,
        top_tracks: [
          { id: archangel, title: "Archangel", artist_name: "Burial", play_count: 2 },
          { id: nearDark, title: "Near Dark", artist_name: "Burial", play_count: 1 },
        ],
        top_artists: [{ id: burial, name: "Burial", play_count: 3 }],
        top_genres: [{ genre: "Garage", play_count: 3 }],
        hourly_distribution: counts(24, { 8: 1, 9: 1, 22: 1 }),
        daily_distribution: counts(7, { 1: 1, 4: 1, 5: 1 }),
      }),
    );
  });

  it("counts plays from exactly 7, 30 or 365 days ago, or all time", async () => {
    for (const start of ["2026-12-08", "2026-11-15", "2025-12-15"]) {
      await recordPlay(listener, archangel, `${start} 12:00:00.000000`);
      await recordPlay(listener, archangel, `${start} 11:59:59.999000`);
    }

    const totals = await Promise.all(
      ["week", "month", "year", "all_time"].map(async (range) => (await stats(`?time_range=${range}`)).listening),
    );

    expect(totals.map((listening) => [listening.time_range, listening.total_plays])).toEqual([
      ["week", 1],
      ["month", 3],
      ["year", 5],
      ["all_time", 6],
    ]);
  });

  it("refuses any other time range", async () => {
    for (const range of ["day", "", "Month"])
      expect(await getJson(`/api/v1/stats?time_range=${range}`)).toEqual({
        status: 422,
        type: "application/json; charset=utf-8",
        body: { error: "time_range must be one of: week, month, year, all_time" },
      });
  });

  it("counts streaks over every play's date, the current one forgiving a missed day", async () => {
    for (const day of ["12-14", "12-12", "12-11", "12-10", "11-01", "10-31", "10-30", "10-29", "10-28"])
      await recordPlay(listener, sine, `2026-${day} 23:59:59.000000`);

    const { listening } = await stats("?time_range=week");

    expect([listening.current_streak, listening.longest_streak]).toEqual([4, 5]);
  });

  it("answers zeros for a user with no music and no plays", async () => {
    await resetLibrary();
    await createListener();

    const body = await stats();

    expect(body.library).toEqual({
      track_count: 0,
      album_count: 0,
      artist_count: 0,
      total_duration: 0,
      total_file_size: 0,
      avg_track_duration: 0,
      top_genres: {},
    });
    expect(body.listening).toMatchObject({
      total_plays: 0,
      total_listening_time: 0,
      current_streak: 0,
      longest_streak: 0,
      top_tracks: [],
      hourly_distribution: counts(24, {}),
    });
  });
});
