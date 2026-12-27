import { env } from "cloudflare:test";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../../src/index";
import { acquireRun, releaseRun } from "../../src/enrichment/runs";
import { fakeNetwork } from "../support/network";
import { createAlbum, createArtist, createTrack, resetLibrary } from "../support/library";
import { createListener } from "../support/subsonic";

let listener: number;
let track: number;
let requests: URL[];
let appleRequests: Request[];
let answerMusicBrainz: () => Response | Promise<Response>;
let privateKeyPem: string;

beforeAll(async () => {
  const keys = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  const der = new Uint8Array((await crypto.subtle.exportKey("pkcs8", keys.privateKey)) as ArrayBuffer);
  const base64 = btoa(String.fromCharCode(...der)).replace(/.{64}/g, "$&\n");
  privateKeyPem = `-----BEGIN PRIVATE KEY-----\n${base64}\n-----END PRIVATE KEY-----\n`;
});

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
  const artist = await createArtist(listener, "Burial");
  const album = await createAlbum(listener, artist, "Untrue");
  track = await createTrack(listener, album, artist, "Archangel", { duration: 238.5 });
  requests = [];
  appleRequests = [];
  answerMusicBrainz = () => Response.json({ recordings: [] });
  fakeNetwork(async (request) => {
    const url = new URL(request.url);
    if (url.host === "musicbrainz.org") {
      requests.push(url);
      return answerMusicBrainz();
    }
    if (url.host === "api.music.apple.com") {
      appleRequests.push(request);
      return Response.json({ results: {} });
    }
    return null;
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const queue = (kind: string, trackId = track) =>
  env.DB.prepare(
    `INSERT INTO pending_work (kind, record_type, record_id, created_at, updated_at)
     VALUES (?, 'Track', ?, '2026-12-15 00:00:00', '2026-12-15 00:00:00')`,
  )
    .bind(kind, trackId)
    .run();

async function scheduled(cron: string) {
  const pending: Promise<unknown>[] = [];
  const ctx = {
    waitUntil: (promise: Promise<unknown>) => pending.push(promise),
    passThroughOnException() {},
  };
  await worker.scheduled!(
    { cron, scheduledTime: Date.now(), noRetry() {} } as ScheduledController,
    {
      ...env,
      MUSICBRAINZ_INTERVAL_MS: "0",
      APPLE_MUSIC_TEAM_ID: "TEAM123456",
      APPLE_MUSIC_KEY_ID: "KEY7890ABC",
      APPLE_MUSIC_PRIVATE_KEY: privateKeyPem,
    },
    ctx as unknown as ExecutionContext,
  );
  await Promise.all(pending);
}

async function trigger(authorization?: string, body?: unknown) {
  const pending: Promise<unknown>[] = [];
  const ctx = {
    waitUntil: (promise: Promise<unknown>) => pending.push(promise),
    passThroughOnException() {},
  };
  const response = await worker.fetch(
    new Request("https://example.com/api/import/enrichment/run", {
      method: "POST",
      headers: {
        ...(authorization ? { authorization } : {}),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    {
      ...env,
      ENRICHMENT_TRIGGER_SECRET: "operator-secret",
      MUSICBRAINZ_INTERVAL_MS: "0",
      APPLE_MUSIC_TEAM_ID: "TEAM123456",
      APPLE_MUSIC_KEY_ID: "KEY7890ABC",
      APPLE_MUSIC_PRIVATE_KEY: privateKeyPem,
    },
    ctx as unknown as ExecutionContext,
  );
  return { response, pending };
}

describe("manual enrichment runs", () => {
  it("refuses a request without operator credentials", async () => {
    const { response } = await trigger();

    expect(response.status).toBe(401);
  });

  it("schedules Apple Music for an operator", async () => {
    await env.DB.prepare(
      `INSERT INTO pending_work (kind, record_type, record_id, created_at, updated_at)
       VALUES ('apple_music', 'Track', ?, '2026-12-15 00:00:00', '2026-12-15 00:00:00')`,
    )
      .bind(track)
      .run();

    const { response, pending } = await trigger("Bearer operator-secret");

    expect(response.status).toBe(202);
    await Promise.all(pending);
    expect(appleRequests).toHaveLength(1);
    expect(
      await env.DB.prepare(`SELECT count(*) AS n FROM pending_work WHERE kind = 'apple_music'`).first<number>("n"),
    ).toBe(0);
  });

  it("can run only the requested enrichment kind", async () => {
    for (const kind of ["musicbrainz", "apple_music"]) {
      await env.DB.prepare(
        `INSERT INTO pending_work (kind, record_type, record_id, created_at, updated_at)
         VALUES (?, 'Track', ?, '2026-12-15 00:00:00', '2026-12-15 00:00:00')`,
      )
        .bind(kind, track)
        .run();
    }

    const { response, pending } = await trigger("Bearer operator-secret", { kind: "musicbrainz" });

    expect(response.status).toBe(202);
    await Promise.all(pending);
    expect(requests).toHaveLength(1);
    expect(appleRequests).toHaveLength(0);
    expect(
      await env.DB.prepare(`SELECT count(*) AS n FROM pending_work WHERE kind = 'apple_music'`).first<number>("n"),
    ).toBe(1);
  });

  it("rejects a manual run while the same kind is active", async () => {
    const lease = await acquireRun(env.DB, "musicbrainz");
    expect(lease).not.toBeNull();

    const { response, pending } = await trigger("Bearer operator-secret");

    expect(response.status).toBe(409);
    expect(pending).toHaveLength(0);
    if (lease) await releaseRun(env.DB, lease).run();
  });

  it("uses the five-minute cron fallback and ignores the old minute trigger", async () => {
    await env.DB.prepare(
      `INSERT INTO pending_work (kind, record_type, record_id, created_at, updated_at)
       VALUES ('musicbrainz', 'Track', ?, '2026-12-15 00:00:00', '2026-12-15 00:00:00')`,
    )
      .bind(track)
      .run();

    await scheduled("*/5 * * * *");
    expect(requests).toHaveLength(1);

    await scheduled("* * * * *");
    expect(requests).toHaveLength(1);
  });

  it("schedules MusicBrainz for an operator", async () => {
    await env.DB.prepare(
      `INSERT INTO pending_work (kind, record_type, record_id, created_at, updated_at)
       VALUES ('musicbrainz', 'Track', ?, '2026-12-15 00:00:00', '2026-12-15 00:00:00')`,
    )
      .bind(track)
      .run();

    const { response, pending } = await trigger("Bearer operator-secret");

    expect(response.status).toBe(202);
    expect(pending).toHaveLength(1);
    await Promise.all(pending);
    expect(requests).toHaveLength(1);
    expect(
      await env.DB.prepare(`SELECT count(*) AS n FROM pending_work WHERE kind = 'musicbrainz'`).first<number>("n"),
    ).toBe(0);
  });

  it("rate limits operator triggers by address", async () => {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const { response, pending } = await trigger("Bearer operator-secret", { kind: "musicbrainz" });
      expect(response.status).toBe(202);
      await Promise.all(pending);
    }

    const { response, pending } = await trigger("Bearer operator-secret", { kind: "musicbrainz" });
    expect(response.status).toBe(429);
    expect(pending).toHaveLength(0);
  });

  it("takes no more work after 20 seconds, as Cloudflare cancels it 30 seconds after the answer", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    await queue("musicbrainz");
    await queue("musicbrainz");
    answerMusicBrainz = () => {
      vi.setSystemTime(Date.now() + 21_000);
      return Response.json({ recordings: [] });
    };

    const { pending } = await trigger("Bearer operator-secret", { kind: "musicbrainz" });
    await Promise.all(pending);

    expect(requests).toHaveLength(1);
  });

  it("runs Apple Music beside MusicBrainz, so both fit in the time allowed", async () => {
    await queue("musicbrainz");
    await queue("apple_music");
    let answer!: (response: Response) => void;
    answerMusicBrainz = () => new Promise<Response>((resolve) => (answer = resolve));

    const { pending } = await trigger("Bearer operator-secret");
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    try {
      await vi.waitFor(() => expect(appleRequests).toHaveLength(1));
    } finally {
      answer(Response.json({ recordings: [] }));
      await Promise.all(pending);
    }
  });

  it("starts again two minutes after a run that was cut off", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    await acquireRun(env.DB, "musicbrainz");
    vi.setSystemTime(Date.now() + 2 * 60_000);

    const { response, pending } = await trigger("Bearer operator-secret", { kind: "musicbrainz" });
    await Promise.all(pending);

    expect(response.status).toBe(202);
  });
});
