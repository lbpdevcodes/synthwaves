import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attachAudio, createAlbum, createArtist, createTrack, createUser, resetLibrary } from "../support/library";
import { getJson, rest, sendJson } from "../support/rest";
import { createVisitor, open, ORIGIN, read, send, signedIn } from "../support/web";

let listener: number;

beforeEach(async () => {
  await resetLibrary();
  listener = await createVisitor();
  vi.useFakeTimers({ toFake: ["Date"] });
});

afterEach(() => void vi.useRealTimers());

async function createSong(title: string, { user = listener, duration = 200 } = {}) {
  const artist = await createArtist(user, `${title}'s artist`);
  const track = await createTrack(user, await createAlbum(user, artist, "Untrue"), artist, title, { duration });
  await attachAudio(track);
  return track;
}

const destroyTrack = (id: number) => env.DB.prepare(`DELETE FROM "tracks" WHERE "id" = ?`).bind(id).run();

interface Playback {
  songs: { id: number; title: string }[];
  index: number;
  position: number;
  playing: boolean;
}

const saved = async () => (await read<{ playback: Playback | null }>("/web/playback")).playback;

const save = (playback: object) => send("PUT", "/web/playback", { turn: 0, playback: report(playback) });

const report = (playback: object) => ({
  queue_id: "q",
  volume: null,
  track_ids: [],
  unshuffled_ids: null,
  index: 0,
  position: 0,
  playing: false,
  repeat: "off",
  counted: false,
  ...playback,
});

describe("the playback session", () => {
  it("gives another device the songs, the place in them and the position", async () => {
    const [first, second] = [await createSong("Archangel"), await createSong("Near Dark")];

    expect((await save({ track_ids: [second, first], index: 1, position: 83.5 })).status).toBe(204);

    expect(await saved()).toMatchObject({
      songs: [{ title: "Near Dark" }, { title: "Archangel" }],
      index: 1,
      position: 83.5,
    });
  });

  it("is nothing until a device has played", async () => {
    expect(await saved()).toBeNull();
  });

  it("holds none of another account's songs", async () => {
    const own = await createSong("Archangel");
    const theirs = await createSong("Raver", { user: await createUser("other@example.com", "secret") });

    await save({ track_ids: [own, theirs] });

    expect((await saved())!.songs.map(({ title }) => title)).toEqual(["Archangel"]);
  });

  it("stays on the same song when one before it is deleted", async () => {
    const [gone, current] = [await createSong("Endorphin"), await createSong("Archangel")];
    await save({ track_ids: [gone, current], index: 1, position: 40 });

    await destroyTrack(gone);

    expect(await saved()).toMatchObject({ songs: [{ title: "Archangel" }], index: 0, position: 40 });
  });

  it("goes on with the next song, from its start, when the current one is deleted", async () => {
    const [gone, next] = [await createSong("Endorphin"), await createSong("Archangel")];
    await save({ track_ids: [gone, next], index: 0, position: 40 });

    await destroyTrack(gone);

    expect(await saved()).toMatchObject({ songs: [{ title: "Archangel" }], index: 0, position: 0 });
  });

  it("goes back to the first song when the current one was the last, and is deleted", async () => {
    const [first, second, gone] = [
      await createSong("Archangel"),
      await createSong("Raver"),
      await createSong("Etched"),
    ];
    await save({ track_ids: [first, second, gone], index: 2, position: 40 });

    await destroyTrack(gone);

    expect(await saved()).toMatchObject({ index: 0, position: 0 });
  });

  it("is nothing once every song in it is deleted", async () => {
    const gone = await createSong("Endorphin");
    await save({ track_ids: [gone] });

    await destroyTrack(gone);

    expect(await saved()).toBeNull();
  });

  it("moves on while it plays", async () => {
    await save({ track_ids: [await createSong("Archangel")], position: 40, playing: true });

    vi.setSystemTime(Date.now() + 15_000);

    const { position, playing } = (await saved())!;
    expect(position).toBeCloseTo(55, 0);
    expect(playing).toBe(true);
  });

  it("waits at the song's end when the device that played it went silent", async () => {
    await save({ track_ids: [await createSong("Archangel", { duration: 200 })], position: 190, playing: true });

    vi.setSystemTime(Date.now() + 3_600_000);

    expect((await saved())!.position).toBe(200);
  });

  it("keeps repeat, and whether this play was counted", async () => {
    await save({ track_ids: [await createSong("Archangel")], repeat: "all", counted: true });

    expect(await saved()).toMatchObject({ repeat: "all", counted: true });
  });

  it("counts the next song anew when the counted one is deleted", async () => {
    const [gone, next] = [await createSong("Endorphin"), await createSong("Archangel")];
    await save({ track_ids: [gone, next], counted: true });

    await destroyTrack(gone);

    expect(await saved()).toMatchObject({ counted: false });
  });

  it("keeps the order a shuffled queue came from, less its deleted songs", async () => {
    const [first, gone, last] = [await createSong("Archangel"), await createSong("Raver"), await createSong("Etched")];
    await save({ track_ids: [last, gone, first], unshuffled_ids: [first, gone, last] });

    await destroyTrack(gone);

    expect(await saved()).toMatchObject({ unshuffled_ids: [first, last] });
  });

  it.each([
    ["no songs", { track_ids: [] }],
    ["an id that isn't one", { track_ids: ["1); --"] }],
    ["more songs than a queue holds", { track_ids: Array.from({ length: 10_001 }, (_, i) => i + 1) }],
    ["a place outside the queue", { index: 1 }],
    ["a position before the start", { position: -1 }],
    ["a repeat there isn't", { repeat: "twice" }],
    ["playing that is no yes or no", { playing: "true" }],
    ["counted that is no yes or no", { counted: 1 }],
    ["a queue with no id", { queue_id: "" }],
    ["a volume louder than full", { volume: 1.1 }],
    ["an unshuffled order that isn't one", { unshuffled_ids: [1.5] }],
  ])("refuses %s, and keeps what it had", async (_, wrong) => {
    const song = await createSong("Archangel");
    await save({ track_ids: [song], position: 12 });

    const response = await save({ track_ids: [song], ...wrong });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: `${Object.keys(wrong)[0]} is missing or wrong` });
    expect(await saved()).toMatchObject({ songs: [{ title: "Archangel" }], position: 12 });
  });

  it.each([
    ["no playback", { turn: 0, playback: null }],
    ["no turn", {}],
    ["nothing", null],
  ])("refuses %s", async (_, body) => {
    expect((await send("PUT", "/web/playback", body)).status).toBe(400);
  });

  it("refuses a device whose turn is over", async () => {
    const track = await createSong("Archangel");

    const response = await send("PUT", "/web/playback", { turn: 3, playback: report({ track_ids: [track] }) });

    expect(response.status).toBe(409);
    expect(await saved()).toBeNull();
  });

  it("refuses a body that isn't JSON", async () => {
    const response = await open("/web/playback", await signedIn(), {
      method: "PUT",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: "{",
    });

    expect(response.status).toBe(400);
  });

  it("is the same for an app with a token", async () => {
    const [onTheWeb, inTheApp] = [await createSong("Archangel"), await createSong("Near Dark")];
    await save({ track_ids: [onTheWeb], position: 30 });

    expect((await getJson("/api/v1/playback")).body).toMatchObject({
      playback: { songs: [{ title: "Archangel" }], position: 30 },
    });

    await sendJson("PUT", "/api/v1/playback", { turn: 0, playback: report({ track_ids: [inTheApp], position: 5 }) });

    expect(await saved()).toMatchObject({ songs: [{ title: "Near Dark" }], position: 5 });
  });

  it("is nobody's without a token", async () => {
    expect((await rest("/api/v1/playback")).status).toBe(401);
  });
});
