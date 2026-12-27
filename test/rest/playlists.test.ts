import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addToPlaylist,
  attachAudio,
  createAlbum,
  createArtist,
  createPlaylist,
  createTrack,
  createUser,
  resetLibrary,
} from "../support/library";
import { getJson, send, sendForm, sendJson } from "../support/rest";
import { createListener } from "../support/subsonic";

let listener: number;
let burial: number;
let untrue: number;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
  burial = await createArtist(listener, "Burial");
  untrue = await createAlbum(listener, burial, "Untrue");
});

const made = (day: number) => ({
  created_at: `2026-11-${String(day).padStart(2, "0")} 10:00:00.250000`,
  updated_at: `2026-11-${String(day).padStart(2, "0")} 11:00:00.000000`,
});

const names = (body: { playlists: { name: string }[] }) => body.playlists.map((playlist) => playlist.name);

async function strangersPlaylist() {
  const stranger = await createUser("stranger@example.com", "secret");
  return createPlaylist(stranger, "Theirs", made(9));
}

describe("GET /api/v1/playlists", () => {
  it("lists the user's playlists newest first, each with its track count", async () => {
    const nightBus = await createPlaylist(listener, "Night Bus", made(1));
    await createPlaylist(listener, "Dawn", made(2));
    await addToPlaylist(nightBus, await createTrack(listener, untrue, burial, "Archangel"), 1);
    await addToPlaylist(nightBus, await createTrack(listener, untrue, burial, "Near Dark"), 2);
    await strangersPlaylist();

    const { status, body } = await getJson("/api/v1/playlists");

    expect(status).toBe(200);
    expect(names(body)).toEqual(["Dawn", "Night Bus"]);
    expect(JSON.stringify(body.playlists[1])).toBe(
      JSON.stringify({
        id: nightBus,
        created_at: "2026-11-01T10:00:00.250Z",
        name: "Night Bus",
        tracks_count: 2,
        updated_at: "2026-11-01T11:00:00.000Z",
      }),
    );
    expect(body.pagination).toEqual({ page: 1, per_page: 24, total_pages: 1, total_count: 2 });
  });

  it("finds playlists whose name contains q", async () => {
    await createPlaylist(listener, "Night Bus", made(1));
    await createPlaylist(listener, "Late Night", made(2));
    await createPlaylist(listener, "Dawn", made(3));

    expect(names((await getJson("/api/v1/playlists?q=night")).body)).toEqual(["Late Night", "Night Bus"]);
  });

  it("sorts by any column and pages", async () => {
    await createPlaylist(listener, "Night Bus", made(1));
    await createPlaylist(listener, "Late Night", made(2));
    await createPlaylist(listener, "Dawn", made(3));

    const { body } = await getJson("/api/v1/playlists?sort=name&direction=asc&per_page=2&page=2");

    expect([names(body), body.pagination.total_pages]).toEqual([["Night Bus"], 2]);
  });
});

describe("GET /api/v1/playlists/:id", () => {
  it("answers the playlist with its tracks in order, their total duration and the page", async () => {
    const nightBus = await createPlaylist(listener, "Night Bus", made(1));
    const archangel = await createTrack(listener, untrue, burial, "Archangel", { duration: 238.5 });
    const nearDark = await createTrack(listener, untrue, burial, "Near Dark", { duration: 230 });
    await attachAudio(archangel);
    const second = await addToPlaylist(nightBus, archangel, 2);
    await addToPlaylist(nightBus, nearDark, 1);

    const { status, body } = await getJson(`/api/v1/playlists/${nightBus}`);

    expect(status).toBe(200);
    expect(Object.keys(body)).toEqual([
      "id",
      "created_at",
      "name",
      "tracks_count",
      "updated_at",
      "total_duration",
      "tracks",
      "pagination",
    ]);
    expect(body.total_duration).toBe(468.5);
    expect(body.tracks.map((entry: { track: { title: string } }) => entry.track.title)).toEqual([
      "Near Dark",
      "Archangel",
    ]);
    expect(JSON.stringify(body.tracks[1])).toBe(
      JSON.stringify({
        playlist_track_id: second,
        position: 2,
        track: {
          id: archangel,
          album: { id: untrue, title: "Untrue" },
          artist: { id: burial, name: "Burial" },
          duration: 238.5,
          has_audio: true,
          title: "Archangel",
        },
      }),
    );
    expect(body.tracks[0].track.has_audio).toBe(false);
    expect(body.pagination).toEqual({ page: 1, per_page: 50, total_pages: 1, total_count: 2 });
  });

  it("answers an empty playlist with no tracks and a total duration of 0", async () => {
    const empty = await createPlaylist(listener, "Empty");

    const { body } = await getJson(`/api/v1/playlists/${empty}`);

    expect([body.total_duration, body.tracks, body.pagination.total_count]).toEqual([0, [], 0]);
  });

  it("pages the tracks, at most 100 to a page", async () => {
    const nightBus = await createPlaylist(listener, "Night Bus");
    for (const [position, title] of ["Archangel", "Near Dark", "Ghost Hardware"].entries())
      await addToPlaylist(nightBus, await createTrack(listener, untrue, burial, title), position + 1);

    const second = (await getJson(`/api/v1/playlists/${nightBus}?per_page=2&page=2`)).body;
    const capped = (await getJson(`/api/v1/playlists/${nightBus}?per_page=500`)).body;

    expect(second.tracks.map((entry: { position: number }) => entry.position)).toEqual([3]);
    expect([second.total_duration, capped.pagination.per_page]).toEqual([0, 100]);
  });

  it("answers 404 for another user's playlist, an unknown id or one that isn't a number", async () => {
    for (const id of [String(await strangersPlaylist()), "999999", "abc"])
      expect(await getJson(`/api/v1/playlists/${id}`)).toEqual({
        status: 404,
        type: "application/json; charset=utf-8",
        body: { error: "Not found" },
      });
  });
});

const NOW = "2026-12-15T12:00:00.250Z";
const STORED_NOW = "2026-12-15 12:00:00.250000";

const playlistRows = async () =>
  (
    await env.DB.prepare(
      "SELECT id, name, user_id, playlist_tracks_count, created_at, updated_at FROM playlists ORDER BY id",
    ).all()
  ).results;

const entries = async (playlist: number) =>
  (
    await env.DB.prepare("SELECT track_id, position FROM playlist_tracks WHERE playlist_id = ? ORDER BY position")
      .bind(playlist)
      .all()
  ).results;

describe("POST /api/v1/playlists", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(NOW));
  });
  afterEach(() => vi.useRealTimers());

  it("creates a playlist named under the playlist key, and answers it", async () => {
    const { status, body } = await sendJson("POST", "/api/v1/playlists", { playlist: { name: "Night Bus" } });

    expect(status).toBe(201);
    expect(JSON.stringify(body)).toBe(
      JSON.stringify({ id: body.id, created_at: NOW, name: "Night Bus", tracks_count: 0, updated_at: NOW }),
    );
    expect(await playlistRows()).toEqual([
      {
        id: body.id,
        name: "Night Bus",
        user_id: listener,
        playlist_tracks_count: 0,
        created_at: STORED_NOW,
        updated_at: STORED_NOW,
      },
    ]);
  });

  it("takes the name flat in JSON, or nested in a form, but not flat in a form", async () => {
    const flatJson = await sendJson("POST", "/api/v1/playlists", { name: "Flat" });
    const nestedForm = await sendForm("POST", "/api/v1/playlists", [["playlist[name]", "Nested"]]);
    const flatForm = await sendForm("POST", "/api/v1/playlists", [["name", "Refused"]]);

    expect([flatJson.status, nestedForm.status, flatForm.status]).toEqual([201, 201, 400]);
    expect((await playlistRows()).map((row) => row.name)).toEqual(["Flat", "Nested"]);
  });

  it("adds the user's tracks in the order given, duplicates included, and counts them", async () => {
    const [archangel, nearDark, ghostHardware] = [
      await createTrack(listener, untrue, burial, "Archangel"),
      await createTrack(listener, untrue, burial, "Near Dark"),
      await createTrack(listener, untrue, burial, "Ghost Hardware"),
    ];
    const stranger = await createUser("stranger@example.com", "secret");
    const theirArtist = await createArtist(stranger, "Someone");
    const theirs = await createTrack(stranger, await createAlbum(stranger, theirArtist, "x"), theirArtist, "x");

    const { body } = await sendJson("POST", "/api/v1/playlists", {
      playlist: { name: "Night Bus" },
      track_ids: [nearDark, archangel, nearDark, `${ghostHardware}abc`, theirs, 999999, null],
    });

    expect(body.tracks_count).toBe(4);
    expect(await entries(body.id)).toEqual([
      { track_id: nearDark, position: 1 },
      { track_id: archangel, position: 2 },
      { track_id: nearDark, position: 3 },
      { track_id: ghostHardware, position: 4 },
    ]);
    expect((await playlistRows())[0]).toMatchObject({ playlist_tracks_count: 4, updated_at: STORED_NOW });
  });

  it("refuses a blank or missing name with 422, saving nothing", async () => {
    for (const playlist of [{ name: "" }, { name: " \u3000" }, { name: null }, { name: ["x"] }, { other: 1 }])
      expect(await sendJson("POST", "/api/v1/playlists", { playlist })).toEqual({
        status: 422,
        type: "application/json; charset=utf-8",
        body: { errors: ["Name can't be blank"] },
      });
    expect(await playlistRows()).toEqual([]);
  });

  it("saves a number or a boolean as the text Rails casts it to", async () => {
    await sendJson("POST", "/api/v1/playlists", { playlist: { name: 5 } });
    await sendJson("POST", "/api/v1/playlists", { playlist: { name: true } });

    expect((await playlistRows()).map((row) => row.name)).toEqual(["5", "t"]);
  });

  it("answers 400 without a playlist, and 500 when the playlist isn't a hash", async () => {
    const statuses = [];
    for (const body of [
      {},
      { playlist: "" },
      { playlist: {} },
      { playlist: "x" },
      { playlist: false },
      { playlist: [{ name: "x" }] },
    ])
      statuses.push((await sendJson("POST", "/api/v1/playlists", body)).status);

    expect(statuses).toEqual([400, 400, 400, 500, 500, 500]);
    expect(await playlistRows()).toEqual([]);
  });

  it("saves the playlist, then answers 500, when track_ids isn't a list", async () => {
    const { status } = await sendJson("POST", "/api/v1/playlists", { playlist: { name: "Kept" }, track_ids: "1,2" });

    expect([status, (await playlistRows()).map((row) => row.name)]).toEqual([500, ["Kept"]]);
  });
});

describe("PATCH /api/v1/playlists/:id", () => {
  afterEach(() => vi.useRealTimers());

  it("renames the user's playlist, nested or flat, by PATCH or PUT", async () => {
    const nightBus = await createPlaylist(listener, "Night Bus", made(1));
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(NOW));

    const patched = await sendJson("PATCH", `/api/v1/playlists/${nightBus}`, { playlist: { name: "Dawn" } });
    const put = await sendJson("PUT", `/api/v1/playlists/${nightBus}`, { name: "Dusk" });

    expect(patched).toMatchObject({ status: 200, body: { id: nightBus, name: "Dawn", updated_at: NOW } });
    expect(put).toMatchObject({ status: 200, body: { name: "Dusk", created_at: "2026-11-01T10:00:00.250Z" } });
    expect(await playlistRows()).toMatchObject([{ name: "Dusk", updated_at: STORED_NOW }]);
  });

  it("leaves updated_at alone when the name doesn't change", async () => {
    const nightBus = await createPlaylist(listener, "Night Bus", made(1));

    const { body } = await sendJson("PATCH", `/api/v1/playlists/${nightBus}`, { playlist: { name: "Night Bus" } });

    expect(body.updated_at).toBe("2026-11-01T11:00:00.000Z");
  });

  it("refuses a blank name with 422, keeping the old one", async () => {
    const nightBus = await createPlaylist(listener, "Night Bus", made(1));

    const answer = await sendJson("PATCH", `/api/v1/playlists/${nightBus}`, { playlist: { name: " " } });

    expect([answer.status, answer.body]).toEqual([422, { errors: ["Name can't be blank"] }]);
    expect(await playlistRows()).toMatchObject([{ name: "Night Bus" }]);
  });

  it("looks for the playlist before it requires a name, so an unknown one is 404 with any body", async () => {
    const answer = await sendJson("PATCH", "/api/v1/playlists/999999", {});

    expect([answer.status, answer.body]).toEqual([404, { error: "Not found" }]);
  });

  it("answers 404 for another user's playlist or an unknown one, and 400 first for a body it can't read", async () => {
    const theirs = await strangersPlaylist();
    const statuses = [];
    for (const id of [theirs, 999999])
      statuses.push((await sendJson("PATCH", `/api/v1/playlists/${id}`, { playlist: { name: "Mine" } })).status);
    statuses.push((await send("PATCH", "/api/v1/playlists/999999", { text: "{", type: "application/json" })).status);

    expect(statuses).toEqual([404, 404, 400]);
    expect(await playlistRows()).toMatchObject([{ name: "Theirs" }]);
  });
});

describe("DELETE /api/v1/playlists/:id", () => {
  it("deletes the user's playlist and its entries, and no one else's", async () => {
    const archangel = await createTrack(listener, untrue, burial, "Archangel");
    const nightBus = await createPlaylist(listener, "Night Bus", made(1));
    const dawn = await createPlaylist(listener, "Dawn", made(2));
    await addToPlaylist(nightBus, archangel, 1);
    await addToPlaylist(dawn, archangel, 1);

    const answer = await sendJson("DELETE", `/api/v1/playlists/${nightBus}`);

    expect([answer.status, answer.body]).toEqual([204, null]);
    expect((await playlistRows()).map((row) => row.id)).toEqual([dawn]);
    expect([await entries(nightBus), await entries(dawn)]).toEqual([[], [{ track_id: archangel, position: 1 }]]);
  });

  it("answers 404 for another user's playlist or an unknown one", async () => {
    const theirs = await strangersPlaylist();

    for (const id of [theirs, 999999])
      expect(await sendJson("DELETE", `/api/v1/playlists/${id}`)).toEqual({
        status: 404,
        type: "application/json; charset=utf-8",
        body: { error: "Not found" },
      });
    expect((await playlistRows()).length).toBe(1);
  });

  it("answers 400 for a body it can't read before it looks for the playlist", async () => {
    const answer = await send("DELETE", "/api/v1/playlists/999999", { text: "{", type: "application/json" });

    expect(answer.status).toBe(400);
  });
});
