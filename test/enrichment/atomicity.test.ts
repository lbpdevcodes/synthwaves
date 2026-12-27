import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { enrichWaitingTracks } from "../../src/enrichment/enricher";
import { fakeNetwork } from "../support/network";
import { createAlbum, createArtist, createTrack, resetLibrary } from "../support/library";
import { createListener } from "../support/subsonic";

let listener: number;
let track: number;
let nextTrack: () => Promise<number>;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
  const artist = await createArtist(listener, "Burial");
  const album = await createAlbum(listener, artist, "Untrue");
  track = await createTrack(listener, album, artist, "Archangel");
  nextTrack = () => createTrack(listener, album, artist, "Near Dark");
  await env.DB.prepare(
    `INSERT INTO pending_work (kind, record_type, record_id, created_at, updated_at)
     VALUES ('musicbrainz', 'Track', ?, '2026-12-15 00:00:00', '2026-12-15 00:00:00')`,
  )
    .bind(track)
    .run();
  fakeNetwork(async (request) =>
    new URL(request.url).host === "musicbrainz.org" ? Response.json({ recordings: [] }) : null,
  );
});

afterEach(async () => {
  await env.DB.prepare(`DROP TRIGGER IF EXISTS reject_pending_work_delete`).run();
  await env.DB.prepare(`DROP TRIGGER IF EXISTS reject_track_result`).run();
  vi.restoreAllMocks();
});

describe("enrichment outcome transactions", () => {
  it("rolls back track changes when queue completion fails", async () => {
    await env.DB.prepare(
      `CREATE TRIGGER reject_pending_work_delete BEFORE DELETE ON pending_work
       BEGIN SELECT RAISE(ABORT, 'queue completion failed'); END`,
    ).run();

    await expect(enrichWaitingTracks({ ...env, MUSICBRAINZ_INTERVAL_MS: "0" })).rejects.toThrow(
      "queue completion failed",
    );

    expect(
      await env.DB.prepare(`SELECT musicbrainz_enrichment_status FROM tracks WHERE id = ?`)
        .bind(track)
        .first<string>("musicbrainz_enrichment_status"),
    ).toBeNull();
    expect(await env.DB.prepare(`SELECT count(*) AS n FROM pending_work`).first<number>("n")).toBe(1);
  });

  it("fails a track whose result can't be saved, and goes on to the next", async () => {
    const second = await nextTrack();
    await env.DB.prepare(
      `INSERT INTO pending_work (kind, record_type, record_id, created_at, updated_at)
       VALUES ('musicbrainz', 'Track', ?, '2026-12-15 00:00:00', '2026-12-15 00:00:00')`,
    )
      .bind(second)
      .run();
    await env.DB.prepare(
      `CREATE TRIGGER reject_track_result BEFORE UPDATE ON tracks
       WHEN OLD.id = ${track} AND NEW.musicbrainz_enrichment_status <> 'failed'
       BEGIN SELECT RAISE(ABORT, 'result refused'); END`,
    ).run();

    await enrichWaitingTracks({ ...env, MUSICBRAINZ_INTERVAL_MS: "0" }).catch(() => {});

    const { results } = await env.DB.prepare(
      `SELECT id, musicbrainz_enrichment_status AS status FROM tracks ORDER BY id`,
    ).all();
    expect(results).toEqual([
      { id: track, status: "failed" },
      { id: second, status: "unmatched" },
    ]);
  });
});
