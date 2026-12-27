import { env } from "cloudflare:test";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { enrichFromAppleMusic } from "../../src/enrichment/apple-music-enricher";
import { fakeNetwork } from "../support/network";
import { createAlbum, createArtist, createTrack, resetLibrary } from "../support/library";
import { createListener } from "../support/subsonic";

let privateKeyPem: string;
let listener: number;
let track: number;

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
  track = await createTrack(listener, album, artist, "Archangel", { duration: 238.5, track_number: 2 });
  await env.DB.prepare(
    `INSERT INTO pending_work (kind, record_type, record_id, created_at, updated_at)
     VALUES ('apple_music', 'Track', ?, '2026-12-15 00:00:00', '2026-12-15 00:00:00')`,
  )
    .bind(track)
    .run();
});

afterEach(() => vi.restoreAllMocks());

const appleEnv = (): Env => ({
  ...env,
  APPLE_MUSIC_TEAM_ID: "TEAM123456",
  APPLE_MUSIC_KEY_ID: "KEY7890ABC",
  APPLE_MUSIC_PRIVATE_KEY: privateKeyPem,
});

const SONG = {
  id: "1440841346",
  type: "songs",
  attributes: {
    name: "Archangel",
    artistName: "Burial",
    durationInMillis: 238000,
    trackNumber: 2,
  },
};

describe("Apple Music enrichment leases", () => {
  it("does not let a stale runner overwrite a newer result", async () => {
    let requests = 0;
    let markStarted!: () => void;
    let answerFirst!: (response: Response) => void;
    const started = new Promise<void>((resolve) => (markStarted = resolve));
    const firstAnswer = new Promise<Response>((resolve) => (answerFirst = resolve));
    fakeNetwork(async (request) => {
      const url = new URL(request.url);
      if (url.host === "musicbrainz.org") return Response.json({ recordings: [] });
      if (url.host !== "api.music.apple.com") return null;
      requests += 1;
      if (requests === 1) {
        markStarted();
        return firstAnswer;
      }
      return Response.json({ results: {} });
    });

    const first = enrichFromAppleMusic(appleEnv());
    await started;
    await env.DB.prepare(`UPDATE "enrichment_claims" SET "expires_at" = '2000-01-01 00:00:00'`).run();
    await env.DB.prepare(`UPDATE "enrichment_runs" SET "expires_at" = '2000-01-01 00:00:00'`).run();
    await enrichFromAppleMusic(appleEnv());

    answerFirst(Response.json({ results: { songs: { data: [SONG] } } }));
    await first;

    expect(
      await env.DB.prepare(`SELECT "enrichment_status" FROM "tracks" WHERE "id" = ?`)
        .bind(track)
        .first<string>("enrichment_status"),
    ).toBe("unmatched");
    expect(
      await env.DB.prepare(`SELECT count(*) AS n FROM pending_work WHERE kind = 'apple_music'`).first<number>("n"),
    ).toBe(0);
  });
});
