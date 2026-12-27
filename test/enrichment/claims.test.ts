import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { runWork } from "../../src/enrichment/work-run";
import { createAlbum, createArtist, createTrack, resetLibrary } from "../support/library";
import { createListener } from "../support/subsonic";

let listener: number;
let artist: number;
let album: number;
let track: number;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
  artist = await createArtist(listener, "Burial");
  album = await createAlbum(listener, artist, "Untrue");
  track = await createTrack(listener, album, artist, "Archangel");
  await env.DB.prepare(
    `INSERT INTO pending_work (kind, record_type, record_id, created_at, updated_at)
     VALUES ('musicbrainz', 'Track', ?, '2026-12-15 00:00:00', '2026-12-15 00:00:00')`,
  )
    .bind(track)
    .run();
});

describe("enrichment claims", () => {
  it("serializes overlapping runs of the same enrichment kind", async () => {
    const second = await createTrack(listener, album, artist, "Near Dark");
    await env.DB.prepare(
      `INSERT INTO pending_work (kind, record_type, record_id, created_at, updated_at)
       VALUES ('musicbrainz', 'Track', ?, '2026-12-15 00:00:00', '2026-12-15 00:00:00')`,
    )
      .bind(second)
      .run();
    let active = 0;
    let maxActive = 0;
    const run = {
      kind: "musicbrainz" as const,
      next: "apple_music" as const,
      budgetMs: 1_000,
      enrich: async () => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await new Promise((resolve) => setTimeout(resolve, 25));
        active -= 1;
        return null;
      },
      fail: async () => {},
    };

    await Promise.all([runWork(env.DB, run), runWork(env.DB, run)]);

    expect(maxActive).toBe(1);
  });

  it("does not process the same work in overlapping runs", async () => {
    let calls = 0;
    const run = {
      kind: "musicbrainz" as const,
      next: "apple_music" as const,
      budgetMs: 1_000,
      enrich: async () => {
        calls += 1;
        await new Promise((resolve) => setTimeout(resolve, 25));
        return null;
      },
      fail: async () => {},
    };

    await Promise.all([runWork(env.DB, run), runWork(env.DB, run)]);

    expect(calls).toBe(1);
    expect(
      await env.DB.prepare(`SELECT count(*) AS n FROM pending_work WHERE kind = 'apple_music'`).first<number>("n"),
    ).toBe(1);
  });
});
