import { env } from "cloudflare:test";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { enrichFromAppleMusic } from "../../src/enrichment/apple-music-enricher";
import { enrichWaitingTracks } from "../../src/enrichment/enricher";
import worker from "../../src/index";
import { fakeNetwork } from "../support/network";
import { createAlbum, createArtist, createTrack, resetLibrary } from "../support/library";
import { createListener } from "../support/subsonic";

let keys: CryptoKeyPair;
let privateKeyPem: string;
let listener: number;
let artist: number;
let album: number;
let track: number;
let requests: Request[];
let answers: (() => Response)[];

// A key as Apple hands it out: a P-256 key in a PKCS #8 .p8 file.
beforeAll(async () => {
  keys = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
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
  artist = await createArtist(listener, "Burial");
  album = await createAlbum(listener, artist, "Untrue");
  track = await createTrack(listener, album, artist, "Archangel", { duration: 238.5, track_number: 2 });
  requests = [];
  answers = [];
  fakeNetwork(async (request) => {
    const url = new URL(request.url);
    if (url.host === "musicbrainz.org") return Response.json({ recordings: [] });
    if (url.host !== "api.music.apple.com") return null;
    requests.push(request);
    return (answers.shift() ?? (() => Response.json({ results: {} })))();
  });
});

afterEach(() => vi.restoreAllMocks());

const appleEnv = (): Env => ({
  ...env,
  APPLE_MUSIC_TEAM_ID: "TEAM123456",
  APPLE_MUSIC_KEY_ID: "KEY7890ABC",
  APPLE_MUSIC_PRIVATE_KEY: privateKeyPem,
  MUSICBRAINZ_INTERVAL_MS: "0",
});

const SONG = {
  id: "1440841346",
  type: "songs",
  attributes: {
    name: "Archangel",
    artistName: "Burial",
    albumName: "Untrue",
    isrc: "GBBPW0700012",
    contentRating: "explicit",
    releaseDate: "2007-11-05",
    durationInMillis: 238000,
    trackNumber: 2,
    genreNames: ["Electronic", "Music"],
  },
};
const song = (id: string, attributes: Partial<typeof SONG.attributes>) => ({
  ...SONG,
  id,
  attributes: { ...SONG.attributes, ...attributes },
});
const answer = (...songs: unknown[]) =>
  answers.push(() => Response.json({ results: { songs: { href: "/v1/catalog/us/search", data: songs } } }));
const queue = (id = track) =>
  env.DB.prepare(
    `INSERT INTO pending_work (kind, record_type, record_id, created_at, updated_at) VALUES ('apple_music', 'Track', ?, '2026-12-15 00:00:00', '2026-12-15 00:00:00')`,
  )
    .bind(id)
    .run();
const trackRow = (id = track) =>
  env.DB.prepare(`SELECT * FROM tracks WHERE id = ?`).bind(id).first<Record<string, unknown>>();
const work = () =>
  env.DB.prepare(`SELECT record_id, attempts, last_error FROM pending_work WHERE kind = 'apple_music' ORDER BY id`)
    .all<{ record_id: number; attempts: number; last_error: string | null }>()
    .then((result) => result.results);

const base64url = (text: string) =>
  Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const decoded = (part: string) => JSON.parse(new TextDecoder().decode(base64url(part)));

describe("a track waits for Apple Music", () => {
  it("once MusicBrainz is done with it, as the MusicBrainz enricher's ensure queues it", async () => {
    await env.DB.prepare(
      `INSERT INTO pending_work (kind, record_type, record_id, created_at, updated_at) VALUES ('musicbrainz', 'Track', ?, '2026-12-15 00:00:00', '2026-12-15 00:00:00')`,
    )
      .bind(track)
      .run();

    await enrichWaitingTracks({ ...env, MUSICBRAINZ_INTERVAL_MS: "0" });

    expect(await work()).toEqual([{ record_id: track, attempts: 0, last_error: null }]);
  });
});

describe("the Apple Music run", () => {
  it("searches the US catalog for five songs by the cleaned artist and title", async () => {
    await env.DB.prepare(`UPDATE tracks SET title = 'Archangel (Official Video)' WHERE id = ?`).bind(track).run();
    await queue();

    await enrichFromAppleMusic(appleEnv());

    const url = new URL(requests[0]!.url);
    expect(url.pathname).toBe("/v1/catalog/us/search");
    expect(Object.fromEntries(url.searchParams)).toEqual({ term: "Burial Archangel", types: "songs", limit: "5" });
  });

  it("signs each search with an ES256 developer token for the team and key", async () => {
    await queue();

    await enrichFromAppleMusic(appleEnv());

    const token = requests[0]!.headers.get("authorization")!.replace(/^Bearer /, "");
    const [header, payload, signature] = token.split(".");
    expect(decoded(header!)).toMatchObject({ alg: "ES256", kid: "KEY7890ABC" });
    const claims = decoded(payload!);
    expect(claims.iss).toBe("TEAM123456");
    expect(claims.exp).toBeGreaterThan(Date.now() / 1000);
    expect(claims.iat).toBeLessThanOrEqual(Date.now() / 1000);
    const verified = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      keys.publicKey,
      base64url(signature!),
      new TextEncoder().encode(`${header}.${payload}`),
    );
    expect(verified).toBe(true);
  });

  it("files a match: the Apple Music id, the rating, and the ISRC and year the track lacks", async () => {
    answer(SONG);
    await queue();

    await enrichFromAppleMusic(appleEnv());

    expect(await trackRow()).toMatchObject({
      apple_music_id: "1440841346",
      content_rating: "explicit",
      isrc: "GBBPW0700012",
      release_year: 2007,
      enrichment_status: "matched",
    });
    expect((await trackRow())!.enriched_at).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{6}$/);
    expect(await work()).toEqual([]);
  });

  it("keeps an ISRC and a release year the track has", async () => {
    await env.DB.prepare(`UPDATE tracks SET isrc = 'GBOWN0000001', release_year = 2008 WHERE id = ?`).bind(track).run();
    answer(SONG);
    await queue();

    await enrichFromAppleMusic(appleEnv());

    expect(await trackRow()).toMatchObject({ isrc: "GBOWN0000001", release_year: 2008, enrichment_status: "matched" });
  });

  it("takes no year from a release date that is only a year, as Date.parse can't", async () => {
    answer(song("1", { releaseDate: "2007" }));
    await queue();

    await enrichFromAppleMusic(appleEnv());

    expect(await trackRow()).toMatchObject({ release_year: null, enrichment_status: "matched" });
  });

  it("picks the song whose length and track number match", async () => {
    answer(song("radio-edit", { durationInMillis: 180000, trackNumber: 9 }), song("album", {}));
    await queue();

    await enrichFromAppleMusic(appleEnv());

    expect((await trackRow())!.apple_music_id).toBe("album");
  });

  it("marks the track unmatched when no song scores 0.6", async () => {
    answer(song("other", { name: "Near Dark", artistName: "Burial", durationInMillis: 1000, trackNumber: 1 }));
    await queue();

    await enrichFromAppleMusic(appleEnv());

    expect(await trackRow()).toMatchObject({ apple_music_id: null, enrichment_status: "unmatched" });
    expect((await trackRow())!.enriched_at).not.toBeNull();
    expect(await work()).toEqual([]);
  });

  it("marks the track unmatched when the search finds no songs", async () => {
    answers.push(() => Response.json({ results: {}, meta: { results: { order: [] } } }));
    await queue();

    await enrichFromAppleMusic(appleEnv());

    expect((await trackRow())!.enrichment_status).toBe("unmatched");
  });

  it("skips a track matched in the last 30 days", async () => {
    await env.DB.prepare(
      `UPDATE tracks SET enrichment_status = 'matched', enriched_at = strftime('%Y-%m-%d %H:%M:%f', 'now', '-29 days') WHERE id = ?`,
    )
      .bind(track)
      .run();
    await queue();

    await enrichFromAppleMusic(appleEnv());

    expect(requests).toHaveLength(0);
    expect(await work()).toEqual([]);
  });

  it("keeps the work when Apple Music is unavailable, counts the try, and stops the run", async () => {
    const second = await createTrack(listener, album, artist, "Near Dark");
    await queue();
    await queue(second);
    answers.push(() => new Response("Service Unavailable", { status: 503 }));

    await enrichFromAppleMusic(appleEnv());

    expect(requests).toHaveLength(1);
    expect((await trackRow())!.enrichment_status).toBeNull();
    expect(await work()).toEqual([
      { record_id: track, attempts: 1, last_error: expect.stringContaining("503") },
      { record_id: second, attempts: 0, last_error: null },
    ]);
  });

  it("counts a refused token as Apple Music being unavailable, so wrong keys fail no track", async () => {
    await queue();
    answers.push(() => new Response('{"errors":[{"status":"401"}]}', { status: 401 }));

    await enrichFromAppleMusic(appleEnv());

    expect((await trackRow())!.enrichment_status).toBeNull();
    expect(await work()).toEqual([{ record_id: track, attempts: 1, last_error: expect.stringContaining("401") }]);
  });

  it("marks the track failed after its tenth unavailable try", async () => {
    await queue();
    await env.DB.prepare(`UPDATE pending_work SET attempts = 9`).run();
    answers.push(() => new Response("Unauthorized", { status: 401 }));

    await enrichFromAppleMusic(appleEnv());

    expect(await trackRow()).toMatchObject({ enrichment_status: "failed", enriched_at: null });
    expect(await work()).toEqual([]);
  });

  it("marks the track failed at once when Apple Music rejects its search, and goes on", async () => {
    const second = await createTrack(listener, album, artist, "Near Dark");
    await queue();
    await queue(second);
    answers.push(() => new Response('{"errors":[{"status":"400"}]}', { status: 400 }));

    await enrichFromAppleMusic(appleEnv());

    expect((await trackRow())!.enrichment_status).toBe("failed");
    expect((await trackRow(second))!.enrichment_status).toBe("unmatched");
    expect(await work()).toEqual([]);
  });

  it("leaves the work waiting while the Apple Music keys aren't set", async () => {
    await queue();

    await enrichFromAppleMusic({
      ...env,
      APPLE_MUSIC_TEAM_ID: "",
      APPLE_MUSIC_KEY_ID: "",
      APPLE_MUSIC_PRIVATE_KEY: "",
    });

    expect(requests).toHaveLength(0);
    expect(await work()).toEqual([{ record_id: track, attempts: 0, last_error: null }]);
  });

  it("runs every five minutes, beside MusicBrainz", async () => {
    answer(SONG);
    await queue();
    const pending: Promise<unknown>[] = [];
    const ctx = { waitUntil: (promise: Promise<unknown>) => pending.push(promise), passThroughOnException() {} };

    await worker.scheduled!(
      { cron: "*/5 * * * *", scheduledTime: Date.now(), noRetry() {} } as ScheduledController,
      appleEnv(),
      ctx as unknown as ExecutionContext,
    );
    await Promise.all(pending);

    expect((await trackRow())!.enrichment_status).toBe("matched");
  });
});
