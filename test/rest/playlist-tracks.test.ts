import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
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

const track = (title: string, extra: Record<string, unknown> = {}) =>
  createTrack(listener, untrue, burial, title, extra);

const entries = async (playlist = nightBus) =>
  (
    await env.DB.prepare("SELECT id, track_id, position FROM playlist_tracks WHERE playlist_id = ? ORDER BY position")
      .bind(playlist)
      .all<{ id: number; track_id: number; position: number }>()
  ).results;

const placed = async (playlist = nightBus) =>
  (await entries(playlist)).map((entry) => [entry.track_id, entry.position]);

const playlistRow = (id = nightBus) =>
  env.DB.prepare("SELECT playlist_tracks_count, updated_at FROM playlists WHERE id = ?").bind(id).first();

async function strangers() {
  const stranger = await createUser("stranger@example.com", "secret");
  const artist = await createArtist(stranger, "Someone");
  const album = await createAlbum(stranger, artist, "Theirs");
  return {
    album,
    track: await createTrack(stranger, album, artist, "Theirs"),
    playlist: await createPlaylist(stranger, "Theirs", MADE),
  };
}

const add = (body: unknown, playlist = nightBus) => sendJson("POST", `/api/v1/playlists/${playlist}/tracks`, body);

describe("POST /api/v1/playlists/:playlist_id/tracks", () => {
  it("adds track_ids after the highest position, skipping tracks already there but not repeats", async () => {
    const [archangel, nearDark, endorphin] = [
      await track("Archangel"),
      await track("Near Dark"),
      await track("Endorphin"),
    ];
    await addToPlaylist(nightBus, archangel, 1);
    await addToPlaylist(nightBus, endorphin, 5);
    const theirs = (await strangers()).track;

    const answer = await add({ track_ids: [nearDark, archangel, String(nearDark), theirs, 999999] });

    expect(answer).toEqual({
      status: 201,
      type: "application/json; charset=utf-8",
      body: { added: 2, tracks_count: 4 },
    });
    expect(await placed()).toEqual([
      [archangel, 1],
      [endorphin, 5],
      [nearDark, 6],
      [nearDark, 7],
    ]);
    expect(await playlistRow()).toEqual({ playlist_tracks_count: 4, updated_at: MADE.updated_at });
  });

  it("adds an album's tracks by disc and track number, skipping those already there", async () => {
    const discTwo = await track("Disc two", { disc_number: 2, track_number: 1 });
    const second = await track("Second", { disc_number: 1, track_number: 2 });
    const first = await track("First", { disc_number: 1, track_number: 1 });
    await addToPlaylist(nightBus, second, 1);

    const answer = await add({ album_id: String(untrue) });

    expect([answer.status, answer.body]).toEqual([201, { added: 2, tracks_count: 3 }]);
    expect(await placed()).toEqual([
      [second, 1],
      [first, 2],
      [discTwo, 3],
    ]);
  });

  it("answers 404 Album not found for another user's album or an unknown one", async () => {
    const theirs = (await strangers()).album;

    for (const album_id of [theirs, 999999])
      expect(await add({ album_id })).toMatchObject({ status: 404, body: { error: "Album not found" } });
    expect(await entries()).toEqual([]);
  });

  it("adds one track_id at the end with 201, or answers 200 with nothing added when it is there", async () => {
    const archangel = await track("Archangel");
    await addToPlaylist(nightBus, await track("Near Dark"), 3);

    const added = await add({ track_id: archangel });
    const again = await add({ track_id: archangel });

    expect([added.status, added.body, again.status, again.body]).toEqual([
      201,
      { added: 1, tracks_count: 2 },
      200,
      { added: 0, tracks_count: 2 },
    ]);
    expect((await placed()).at(-1)).toEqual([archangel, 4]);
  });

  it("answers 404 Track not found for another user's track or an unknown one", async () => {
    const theirs = (await strangers()).track;

    for (const track_id of [theirs, 999999])
      expect(await add({ track_id })).toMatchObject({ status: 404, body: { error: "Track not found" } });
    expect(await entries()).toEqual([]);
  });

  it("takes track_ids over album_id over track_id", async () => {
    const [archangel, nearDark] = [await track("Archangel"), await track("Near Dark")];

    await add({ track_ids: [archangel], album_id: 999999, track_id: nearDark });

    expect(await placed()).toEqual([[archangel, 1]]);
  });

  it("answers 422 when it is given none of them", async () => {
    for (const body of [{}, { track_ids: [], album_id: "", track_id: " " }])
      expect(await add(body)).toEqual({
        status: 422,
        type: "application/json; charset=utf-8",
        body: { error: "track_id, track_ids, or album_id required" },
      });
  });

  it("answers 404 for another user's playlist or an unknown one", async () => {
    const { playlist } = await strangers();
    const archangel = await track("Archangel");

    for (const id of [playlist, 999999])
      expect(await add({ track_id: archangel }, id)).toMatchObject({ status: 404, body: { error: "Not found" } });
    expect(await entries(playlist)).toEqual([]);
  });
});

describe("DELETE /api/v1/playlists/:playlist_id/tracks/:id", () => {
  it("removes the entry and moves each later one up by one, leaving the gaps", async () => {
    const tracks = [await track("A"), await track("B"), await track("C"), await track("D")];
    const ids = [];
    for (const [index, position] of [2, 3, 7, 9].entries())
      ids.push(await addToPlaylist(nightBus, tracks[index]!, position));

    const answer = await sendJson("DELETE", `/api/v1/playlists/${nightBus}/tracks/${ids[1]}`);

    expect([answer.status, answer.body]).toEqual([204, null]);
    expect(await placed()).toEqual([
      [tracks[0], 2],
      [tracks[2], 6],
      [tracks[3], 8],
    ]);
    expect(await playlistRow()).toEqual({ playlist_tracks_count: 3, updated_at: MADE.updated_at });
  });

  it("answers 404 for an entry of another playlist or none", async () => {
    const dawn = await createPlaylist(listener, "Dawn", MADE);
    const elsewhere = await addToPlaylist(dawn, await track("Archangel"), 1);

    for (const id of [elsewhere, 999999])
      expect(await sendJson("DELETE", `/api/v1/playlists/${nightBus}/tracks/${id}`)).toMatchObject({
        status: 404,
        body: { error: "Not found" },
      });
    expect((await entries(dawn)).length).toBe(1);
  });

  it("answers 404 for another user's playlist", async () => {
    const { playlist, track: theirs } = await strangers();
    const entry = await addToPlaylist(playlist, theirs, 1);

    const answer = await sendJson("DELETE", `/api/v1/playlists/${playlist}/tracks/${entry}`);

    expect([answer.status, answer.body, (await entries(playlist)).length]).toEqual([404, { error: "Not found" }, 1]);
  });
});
