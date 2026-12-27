import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { shuffledOrder } from "../../src/rest/playlist-entries";
import {
  addToPlaylist,
  createAlbum,
  createArtist,
  createPlaylist,
  createTrack,
  createUser,
  resetLibrary,
} from "../support/library";
import { sendJson } from "../support/rest";
import { createListener } from "../support/subsonic";

let listener: number;
let burial: number;
let untrue: number;
let nightBus: number;

const MADE = { created_at: "2026-11-01 10:00:00.250000", updated_at: "2026-11-01 11:00:00.000000" };

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
  burial = await createArtist(listener, "Burial");
  untrue = await createAlbum(listener, burial, "Untrue");
  nightBus = await createPlaylist(listener, "Night Bus", MADE);
});

const track = (title: string) => createTrack(listener, untrue, burial, title);

type Entry = { id: number; track_id: number; position: number; updated_at: string };
const entries = async (playlist = nightBus) =>
  (
    await env.DB.prepare(
      "SELECT id, track_id, position, updated_at FROM playlist_tracks WHERE playlist_id = ? ORDER BY position",
    )
      .bind(playlist)
      .all<Entry>()
  ).results;

const playlistRow = (id = nightBus) =>
  env.DB.prepare("SELECT playlist_tracks_count, updated_at FROM playlists WHERE id = ?").bind(id).first();

// Three entries at positions 2, 5 and 9: the ids, in that order.
async function threeEntries(playlist = nightBus) {
  const ids = [];
  for (const [index, position] of [2, 5, 9].entries())
    ids.push(await addToPlaylist(playlist, await track(`Track ${index}`), position));
  return ids as [number, number, number];
}

async function strangersPlaylist() {
  const stranger = await createUser("stranger@example.com", "secret");
  return createPlaylist(stranger, "Theirs", MADE);
}

const order = (body: unknown, playlist = nightBus, method = "PATCH") =>
  sendJson(method, `/api/v1/playlists/${playlist}/track_order`, body);

describe("PATCH /api/v1/playlists/:playlist_id/track_order", () => {
  it("numbers the entries 1..N in the order given, by PATCH or PUT", async () => {
    const [first, second, third] = await threeEntries();

    const patched = await order({ playlist_track_ids: [third, String(first), second] });
    const put = await order({ playlist_track_ids: [second, third, first] }, nightBus, "PUT");

    expect([patched.status, patched.body, put.status]).toEqual([200, { reordered: 3 }, 200]);
    expect((await entries()).map((entry) => [entry.id, entry.position])).toEqual([
      [second, 1],
      [third, 2],
      [first, 3],
    ]);
    expect(await playlistRow()).toEqual({ playlist_tracks_count: 3, updated_at: MADE.updated_at });
  });

  it("refuses anything but a list with an entry in it, with 422", async () => {
    await threeEntries();
    const before = await entries();

    for (const body of [{}, { playlist_track_ids: [] }, { playlist_track_ids: "1,2" }, { playlist_track_ids: [false] }])
      expect(await order(body)).toEqual({
        status: 422,
        type: "application/json; charset=utf-8",
        body: { error: "playlist_track_ids array required" },
      });
    expect(await entries()).toEqual(before);
  });

  it("refuses a list that leaves an entry out, repeats one or names another playlist's, with 422", async () => {
    const [first, second, third] = await threeEntries();
    const elsewhere = await addToPlaylist(await createPlaylist(listener, "Dawn", MADE), await track("x"), 1);
    const before = await entries();

    for (const ids of [
      [first, second],
      [first, second, third, third],
      [first, second, elsewhere],
    ])
      expect(await order({ playlist_track_ids: ids })).toMatchObject({
        status: 422,
        body: { error: "playlist_track_ids must list every entry in the playlist once" },
      });
    expect(await entries()).toEqual(before);
  });

  it("answers 500 for an id with no to_i, as Rails does", async () => {
    const [, second, third] = await threeEntries();

    const answer = await order({ playlist_track_ids: [true, second, third] });

    expect(answer.status).toBe(500);
  });

  it("answers 404 for another user's playlist", async () => {
    const answer = await order({ playlist_track_ids: [1] }, await strangersPlaylist());

    expect([answer.status, answer.body]).toEqual([404, { error: "Not found" }]);
  });
});

describe("POST /api/v1/playlists/:playlist_id/shuffle", () => {
  it("saves the same entries in a new order, numbered 1..N", async () => {
    await threeEntries();
    const before = await entries();

    const answer = await sendJson("POST", `/api/v1/playlists/${nightBus}/shuffle`);

    const after = await entries();
    expect([answer.status, answer.body]).toEqual([200, { shuffled: 3 }]);
    expect(after.map((entry) => entry.position)).toEqual([1, 2, 3]);
    expect(after.map((entry) => entry.id)).not.toEqual(before.map((entry) => entry.id));
    const byId = (list: Entry[]) =>
      [...list].sort((a, b) => a.id - b.id).map(({ id, track_id, updated_at }) => [id, track_id, updated_at]);
    expect(byId(after)).toEqual(byId(before));
  });

  it("answers 404 for another user's playlist", async () => {
    const answer = await sendJson("POST", `/api/v1/playlists/${await strangersPlaylist()}/shuffle`);

    expect([answer.status, answer.body]).toEqual([404, { error: "Not found" }]);
  });
});

describe("shuffledOrder", () => {
  it("rotates an order the shuffle left as it was, so it always changes", () => {
    const keepsEverything = () => 0.999999;

    expect(shuffledOrder([1, 2, 3], keepsEverything)).toEqual([2, 3, 1]);
  });

  it("keeps a shuffle that changed the order", () => {
    const swapsTheEnds = (() => {
      const draws = [0, 0.5];
      return () => draws.shift()!;
    })();

    expect(shuffledOrder([1, 2, 3], swapsTheEnds)).toEqual([3, 2, 1]);
  });
});

describe("POST /api/v1/playlists/:playlist_id/merge", () => {
  it("appends the source's entries after the survivor's highest position, then deletes the source", async () => {
    const [a, b, c, d] = [await track("A"), await track("B"), await track("C"), await track("D")];
    await addToPlaylist(nightBus, a, 1);
    await addToPlaylist(nightBus, b, 4);
    const dawn = await createPlaylist(listener, "Dawn", MADE);
    for (const [trackId, position] of [
      [b, 1],
      [c, 2],
      [c, 3],
      [d, 5],
    ] as const)
      await addToPlaylist(dawn, trackId, position);

    const answer = await sendJson("POST", `/api/v1/playlists/${nightBus}/merge`, { source_playlist_id: dawn });

    expect(answer).toMatchObject({
      status: 200,
      body: { id: nightBus, name: "Night Bus", tracks_count: 5, updated_at: "2026-11-01T11:00:00.000Z" },
    });
    expect((await entries()).map((entry) => [entry.track_id, entry.position])).toEqual([
      [a, 1],
      [b, 4],
      [c, 5],
      [c, 6],
      [d, 7],
    ]);
    expect([await entries(dawn), await playlistRow(dawn)]).toEqual([[], null]);
  });

  it("refuses to merge a playlist into itself", async () => {
    const answer = await sendJson("POST", `/api/v1/playlists/${nightBus}/merge`, { source_playlist_id: nightBus });

    expect([answer.status, answer.body]).toEqual([422, { error: "Cannot merge a playlist into itself." }]);
  });

  it("answers 404 when either playlist isn't the user's, or there is no source", async () => {
    const theirs = await strangersPlaylist();
    const dawn = await createPlaylist(listener, "Dawn", MADE);

    const statuses = [];
    for (const [survivor, body] of [
      [nightBus, { source_playlist_id: theirs }],
      [theirs, { source_playlist_id: dawn }],
      [nightBus, {}],
    ] as const)
      statuses.push((await sendJson("POST", `/api/v1/playlists/${survivor}/merge`, body)).body);

    expect(statuses).toEqual([{ error: "Not found" }, { error: "Not found" }, { error: "Not found" }]);
    expect(await playlistRow(dawn)).not.toBeNull();
  });
});
