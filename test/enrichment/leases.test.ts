import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { enrichWaitingTracks } from "../../src/enrichment/enricher";
import { fakeNetwork } from "../support/network";
import { createAlbum, createArtist, createTrack, resetLibrary } from "../support/library";
import { createListener } from "../support/subsonic";

let track: number;
let requests = 0;
let started: Promise<void>;
let markStarted!: () => void;
let answerFirst!: (response: Response) => void;

const RECORDING = {
  id: "rec-1",
  title: "Archangel",
  length: 238000,
  "artist-credit": [{ name: "Burial", artist: { id: "art-1", name: "Burial" } }],
  tags: [],
  releases: [],
};

beforeEach(async () => {
  await resetLibrary();
  const listener = await createListener();
  const artist = await createArtist(listener, "Burial");
  const album = await createAlbum(listener, artist, "Untrue");
  track = await createTrack(listener, album, artist, "Archangel", { duration: 238.5 });
  await env.DB.prepare(
    `INSERT INTO pending_work (kind, record_type, record_id, created_at, updated_at)
     VALUES ('musicbrainz', 'Track', ?, '2026-12-15 00:00:00', '2026-12-15 00:00:00')`,
  )
    .bind(track)
    .run();
  requests = 0;
  started = new Promise<void>((resolve) => (markStarted = resolve));
  const firstAnswer = new Promise<Response>((resolve) => (answerFirst = resolve));
  fakeNetwork(async (request) => {
    if (new URL(request.url).host !== "musicbrainz.org") return null;
    requests += 1;
    if (requests === 1) {
      markStarted();
      return firstAnswer;
    }
    return Response.json({ recordings: [] });
  });
});

afterEach(() => vi.restoreAllMocks());

describe("enrichment leases", () => {
  it("does not let a stale runner overwrite a newer result", async () => {
    const first = enrichWaitingTracks({ ...env, MUSICBRAINZ_INTERVAL_MS: "0" });
    await started;

    await env.DB.prepare(`UPDATE "enrichment_claims" SET "expires_at" = '2000-01-01 00:00:00'`).run();
    await env.DB.prepare(`UPDATE "enrichment_runs" SET "expires_at" = '2000-01-01 00:00:00'`).run();
    await enrichWaitingTracks({ ...env, MUSICBRAINZ_INTERVAL_MS: "0" });

    answerFirst(Response.json({ recordings: [RECORDING] }));
    await first;

    expect(
      await env.DB.prepare(`SELECT "musicbrainz_enrichment_status" FROM "tracks" WHERE "id" = ?`)
        .bind(track)
        .first<string>("musicbrainz_enrichment_status"),
    ).toBe("unmatched");
    expect(
      await env.DB.prepare(`SELECT count(*) AS n FROM pending_work WHERE kind = 'apple_music'`).first<number>("n"),
    ).toBe(1);
  });
});
