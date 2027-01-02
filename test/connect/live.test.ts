import { env, evictDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listenerToken } from "../support/rest";
import { resetLibrary } from "../support/library";
import { connect, dial, hangUp, listenOn } from "../support/live";
import { createVisitor, open, ORIGIN, PASSWORD, signedIn, submit } from "../support/web";

let listener: number;

beforeEach(async () => {
  await resetLibrary();
  listener = await createVisitor();
  vi.useFakeTimers({ toFake: ["Date"] });
});

afterEach(() => {
  hangUp();
  vi.useRealTimers();
});

const pass = (seconds: number) => void vi.setSystemTime(Date.now() + seconds * 1000);

const ALBUM = { queue_id: "untrue", track_ids: [11, 12, 13], unshuffled_ids: null };
const playing = {
  ...ALBUM,
  index: 1,
  position: 30,
  playing: true,
  repeat: "off",
  counted: false,
  volume: null,
};

describe("connecting", () => {
  it("tells each device who else is there, by name", async () => {
    const office = await connect("a", "Office");
    await connect("b", "Car");

    expect(await office.hears(({ devices }) => devices?.length === 2)).toMatchObject({
      type: "state",
      device_id: null,
      devices: [
        { id: "b", name: "Car", online: true },
        { id: "a", name: "Office", online: true },
      ],
      playback: null,
    });
  });

  it("takes an app with its token", async () => {
    const response = await dial("/api/v1/playback/live?device=c&name=Phone", {
      authorization: `Bearer ${await listenerToken()}`,
    });

    expect(response.status).toBe(101);
    await listenOn(response).hears(({ devices }) => devices?.[0].name === "Phone");
  });

  it.each([
    ["nobody signed in", 401, "device=a&name=Office", { origin: ORIGIN }],
    ["another site", 403, "device=a&name=Office", { origin: "https://evil.example" }],
    ["a device with no name", 400, "device=a", { origin: ORIGIN }],
    ["a device with no id", 400, "name=Office", { origin: ORIGIN }],
  ])("refuses %s", async (who, status, query, headers) => {
    const cookie: Record<string, string> = who === "nobody signed in" ? {} : { cookie: await signedIn() };

    expect((await dial(`/web/playback/live?${query}`, { ...headers, ...cookie })).status).toBe(status);
  });

  it("asks for a WebSocket when there is none", async () => {
    const response = await dial("/web/playback/live?device=a&name=Office", {
      upgrade: "",
      origin: ORIGIN,
      cookie: await signedIn(),
    });

    expect(response.status).toBe(426);
  });
});

describe("taking the turn", () => {
  it("tells every device what plays and where", async () => {
    const [office, car] = [await connect("office"), await connect("car")];

    office.say({ type: "take", playback: playing });

    for (const device of [office, car])
      expect(await device.hears(({ turn }) => turn === 1)).toMatchObject({
        device_id: "office",
        playback: { queue_id: "untrue", index: 1, position: 30, playing: true, repeat: "off", counted: false },
      });
  });

  it("goes to the device that started something last", async () => {
    const [office, car] = [await connect("office"), await connect("car")];
    office.say({ type: "take", playback: playing });
    await car.hears(({ turn }) => turn === 1);

    car.say({ type: "take", playback: { ...playing, queue_id: "kindred", track_ids: [21], index: 0, position: 0 } });

    expect(await office.hears(({ turn }) => turn === 2)).toMatchObject({
      device_id: "car",
      playback: { queue_id: "kindred", index: 0, position: 0 },
    });
  });

  it("is known to a device that connects later, with the position by then", async () => {
    const office = await connect("office");
    office.say({ type: "take", playback: playing });
    await office.hears(({ turn }) => turn === 1);

    pass(10);

    const { playback } = await (await connect("car")).hears(({ turn }) => turn === 1);
    expect(playback.position).toBeCloseTo(40, 0);
  });
});

describe("reporting", () => {
  it("tells the others what the playing device does", async () => {
    const [office, car] = [await connect("office"), await connect("car")];
    office.say({ type: "take", playback: playing });
    await office.hears(({ turn }) => turn === 1);

    office.say({ type: "report", turn: 1, playback: { ...playing, playing: false, position: 35 } });

    await car.hears(({ playback }) => playback?.playing === false && playback.position === 35);
  });

  it("refuses a device that lost its turn, and tells it how things are", async () => {
    const [office, car] = [await connect("office"), await connect("car")];
    office.say({ type: "take", playback: playing });
    await car.hears(({ turn }) => turn === 1);
    car.say({ type: "take", playback: { ...playing, queue_id: "kindred" } });
    await car.hears(({ turn }) => turn === 2);

    office.say({ type: "report", turn: 1, playback: { ...playing, position: 99 } });

    expect(await office.hears(({ type }) => type === "refused")).toMatchObject({ reason: "stale" });
    expect(office.heard.at(-1)).toMatchObject({ type: "state", device_id: "car", playback: { queue_id: "kindred" } });
  });

  it("refuses a device that never had the turn", async () => {
    const [office, car] = [await connect("office"), await connect("car")];
    office.say({ type: "take", playback: playing });
    await car.hears(({ turn }) => turn === 1);

    car.say({ type: "report", turn: 1, playback: { ...playing, position: 99 } });

    expect(await car.hears(({ type }) => type === "refused")).toMatchObject({ reason: "stale" });
  });
});

describe("moving the music to another device", () => {
  it("goes on there from the same place, and the first device hears its turn is over", async () => {
    const [office, car] = [await connect("office"), await connect("car")];
    office.say({ type: "take", playback: playing });
    await car.hears(({ turn }) => turn === 1);

    pass(12);
    car.say({ type: "transfer", turn: 1, to: "car" });

    const moved = await office.hears(({ turn }) => turn === 2);
    expect(moved).toMatchObject({ device_id: "car", playback: { queue_id: "untrue", index: 1, playing: true } });
    expect(moved.playback.position).toBeCloseTo(42, 0);
  });

  it("can be asked for by a third device", async () => {
    const [office, phone] = [await connect("office"), await connect("phone")];
    await connect("car");
    office.say({ type: "take", playback: playing });
    await phone.hears(({ turn }) => turn === 1);

    phone.say({ type: "transfer", turn: 1, to: "car" });

    expect((await phone.hears(({ turn }) => turn === 2)).device_id).toBe("car");
  });

  it.each([
    ["to a device that isn't there", "gone", { turn: 1, to: "kitchen" }],
    ["asked for on an old turn", "stale", { turn: 0, to: "car" }],
  ])("is refused %s", async (_, reason, asked) => {
    const [office, car] = [await connect("office"), await connect("car")];
    office.say({ type: "take", playback: playing });
    await car.hears(({ turn }) => turn === 1);

    car.say({ type: "transfer", ...asked });

    expect(await car.hears(({ type }) => type === "refused")).toMatchObject({ reason });
    expect(car.heard.at(-1)).toMatchObject({ turn: 1, device_id: "office" });
  });

  it("is refused with nothing to move", async () => {
    const car = await connect("car");

    car.say({ type: "transfer", turn: 0, to: "car" });

    expect(await car.hears(({ type }) => type === "refused")).toMatchObject({ reason: "nothing" });
  });
});

describe("controlling the playing device from another", () => {
  async function officePlays() {
    const [office, phone] = [await connect("office"), await connect("phone")];
    office.say({ type: "take", playback: playing });
    await phone.hears(({ turn }) => turn === 1);
    return { office, phone };
  }

  it.each([
    { name: "pause" },
    { name: "resume" },
    { name: "next" },
    { name: "previous" },
    { name: "seek", value: 61.5 },
    { name: "jump", value: 2 },
    { name: "repeat", value: "one" },
    { name: "volume", value: 0.4 },
  ])("passes $name on to it, and to no other", async (command) => {
    const { office, phone } = await officePlays();

    phone.say({ type: "command", turn: 1, command });

    expect(await office.hears(({ type }) => type === "command")).toEqual({ type: "command", command });
    expect(phone.heard.some(({ type }) => type === "command")).toBe(false);
  });

  it("refuses a command meant for the device that played before", async () => {
    const { office, phone } = await officePlays();
    phone.say({ type: "transfer", turn: 1, to: "phone" });
    await phone.hears(({ turn }) => turn === 2);

    office.say({ type: "command", turn: 1, command: { name: "pause" } });

    expect(await office.hears(({ type }) => type === "refused")).toMatchObject({ reason: "stale" });
    expect(phone.heard.some(({ type }) => type === "command")).toBe(false);
  });

  it("refuses a command with nothing playing anywhere", async () => {
    const phone = await connect("phone");

    phone.say({ type: "command", turn: 0, command: { name: "pause" } });

    expect(await phone.hears(({ type }) => type === "refused")).toMatchObject({ reason: "nothing" });
  });

  const CHOSEN = { queue_id: "kindred", track_ids: [21, 22], unshuffled_ids: null, index: 1 };

  it("plays something else there, from its start", async () => {
    const { office, phone } = await officePlays();

    phone.say({ type: "queue", turn: 1, instead_of: "untrue", restart: true, queue: CHOSEN });

    expect(await office.hears(({ playback }) => playback?.queue_id === "kindred")).toMatchObject({
      turn: 1,
      device_id: "office",
      playback: { index: 1, position: 0, playing: true, counted: false },
    });
  });

  it("changes what comes next without disturbing the song", async () => {
    const { office, phone } = await officePlays();
    const longer = { ...ALBUM, queue_id: "untrue+1", track_ids: [11, 12, 13, 14], index: 1 };

    phone.say({ type: "queue", turn: 1, instead_of: "untrue", restart: false, queue: longer });

    const { playback } = await office.hears((said) => said.playback?.queue_id === "untrue+1");
    expect(playback.index).toBe(1);
    expect(playback.position).toBeCloseTo(30, 0);
  });

  it("refuses a change to a queue that has changed since", async () => {
    const { phone } = await officePlays();

    phone.say({ type: "queue", turn: 1, instead_of: "an older one", restart: false, queue: CHOSEN });

    expect(await phone.hears(({ type }) => type === "refused")).toMatchObject({ reason: "stale" });
  });
});

describe("what makes no sense", () => {
  it.each([
    ["no JSON", "{"],
    ["nothing", "null"],
    ["an unknown message", { type: "explode" }],
    ["a take of nothing", { type: "take" }],
    ["a take of null", { type: "take", playback: null }],
    ["a report with a place outside its queue", { type: "report", turn: 0, playback: { ...playing, index: 9 } }],
    ["an unknown command", { type: "command", turn: 0, command: { name: "explode" } }],
    ["a command that is null", { type: "command", turn: 0, command: null }],
    ["a seek to nowhere", { type: "command", turn: 0, command: { name: "seek", value: "60" } }],
    ["a queue with no songs", { type: "queue", turn: 0, instead_of: "x", restart: true, queue: { track_ids: [] } }],
  ])("is refused: %s", async (_, message) => {
    const office = await connect("office");

    office.say(message);

    expect(await office.hears(({ type }) => type === "refused")).toMatchObject({ reason: "malformed" });
  });
});

describe("a device that goes away", () => {
  const savedTurn = async () => (await (await open("/web/playback", await signedIn())).json()) as { turn: number };

  it("stops where it was, and keeps its turn", async () => {
    const [office, phone] = [await connect("office"), await connect("phone")];
    office.say({ type: "take", playback: playing });
    await phone.hears(({ turn }) => turn === 1);

    pass(5);
    office.close();

    const left = await phone.hears(({ playback }) => playback?.playing === false);
    expect(left).toMatchObject({
      device_id: "office",
      devices: [
        { id: "office", online: false },
        { id: "phone", online: true },
      ],
    });
    expect(left.playback.position).toBeCloseTo(35, 0);
  });

  it("plays on in its turn when it comes back", async () => {
    const [office, phone] = [await connect("office"), await connect("phone")];
    office.say({ type: "take", playback: playing });
    await phone.hears(({ turn }) => turn === 1);
    office.close();
    await phone.hears(({ playback }) => playback?.playing === false);

    const back = await connect("office");
    back.say({ type: "report", turn: 1, playback: { ...playing, position: 50 } });

    await phone.hears(({ playback }) => playback?.playing && playback.position === 50);
  });

  it("isn't taken for gone when it connects anew before its old connection ends", async () => {
    const office = await connect("office");
    office.say({ type: "take", playback: playing });
    await office.hears(({ turn }) => turn === 1);

    const again = await connect("office");
    await office.isClosed();
    const phone = await connect("phone");

    const state = await phone.hears(({ turn }) => turn === 1);
    expect(state.devices).toHaveLength(2);
    expect(state.playback.playing).toBe(true);
    expect(again.heard.every(({ playback }) => playback.playing)).toBe(true);
  });

  it("can't be asked for anything", async () => {
    const [office, phone] = [await connect("office"), await connect("phone")];
    office.say({ type: "take", playback: playing });
    await phone.hears(({ turn }) => turn === 1);
    office.close();
    await phone.hears(({ playback }) => playback?.playing === false);

    phone.say({ type: "command", turn: 1, command: { name: "resume" } });
    await phone.hears(({ reason }) => reason === "gone");

    const queue = { queue_id: "kindred", track_ids: [21], unshuffled_ids: null, index: 0 };
    phone.say({ type: "queue", turn: 1, instead_of: "untrue", restart: true, queue });
    await vi.waitUntil(() => phone.heard.filter(({ reason }) => reason === "gone").length === 2);
  });

  it("holds its place, when it goes silent without a word", async () => {
    const office = await connect("office");
    office.say({ type: "take", playback: playing });
    await office.hears(({ turn }) => turn === 1);

    pass(3600);

    const { playback } = await (await connect("phone")).hears(({ turn }) => turn === 1);
    expect(playback.position).toBeLessThanOrEqual(30 + 90);
  });

  it("is moved on from, at the place it held, as of now", async () => {
    const office = await connect("office");
    office.say({ type: "take", playback: playing });
    await office.hears(({ turn }) => turn === 1);
    pass(3600);
    const car = await connect("car");

    car.say({ type: "transfer", turn: 1, to: "car" });
    await car.hears(({ turn }) => turn === 2);
    pass(10);

    const { playback } = await (await connect("phone")).hears(({ turn }) => turn === 2);
    expect(playback.position).toBeCloseTo(30 + 90 + 10, 0);
  });

  it("is heard from by its pings, which wake nobody", async () => {
    const office = await connect("office");
    office.say("ping");

    await office.hears((said) => said === "pong");
    expect((await savedTurn()).turn).toBe(0);
  });
});

describe("the session itself", () => {
  it("goes on with its devices after the server let it sleep", async () => {
    const [office, phone] = [await connect("office"), await connect("phone")];
    office.say({ type: "take", playback: playing });
    await phone.hears(({ turn }) => turn === 1);

    await evictDurableObject(env.PLAYBACK.getByName(String(listener)));
    phone.say({ type: "command", turn: 1, command: { name: "pause" } });

    await office.hears(({ type }) => type === "command");
  });

  it("lets go of every device when one signs out, so that only the others can come back", async () => {
    const cookie = await signedIn();
    const phone = await connect("phone", "Phone", cookie);

    await submit("/session", { _method: "delete" }, { cookie });

    await phone.isClosed();
    await expect(connect("phone", "Phone", cookie)).rejects.toThrow("401");
  });

  it("lets go of every device when the password changes", async () => {
    const phone = await connect("phone");

    const fields = { current_password: PASSWORD, password: "another horse", password_again: "another horse" };
    await submit("/settings/password", fields, { cookie: await signedIn() });

    await phone.isClosed();
  });
});
