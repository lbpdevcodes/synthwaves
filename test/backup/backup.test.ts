import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dumpStatements } from "../../src/backup/dump";
import { BACKUP_TABLES, UNBACKED_TABLES } from "../../src/backup/tables";
import worker from "../../src/index";
import { fakeBucket } from "../support/bucket";
import {
  addToPlaylist,
  createAlbum,
  createArtist,
  createFolder,
  createPlaylist,
  createTrack,
  resetLibrary,
} from "../support/library";
import { createListener } from "../support/subsonic";

let bucket: ReturnType<typeof fakeBucket>;
let track: number;

beforeEach(async () => {
  await resetLibrary();
  const listener = await createListener();
  const artist = await createArtist(listener, "Burial");
  const album = await createAlbum(listener, artist, "Untrue");
  track = await createTrack(listener, album, artist, "Archangel", {
    lyrics: "Holding you;\nit's 'all' I want",
    duration: 238.52,
  });
  await addToPlaylist(await createPlaylist(listener, "Night Bus"), track, 1);
  // A season made before its show, so its parent has the higher id.
  const season = await createFolder(listener, "Season 1");
  const show = await createFolder(listener, "South Park");
  await env.DB.prepare(`UPDATE folders SET parent_id = ? WHERE id = ?`).bind(show, season).run();
  // A deleted row leaves the id counter above max(id).
  await env.DB.prepare(`DELETE FROM tracks WHERE id = ?`)
    .bind(await createTrack(listener, album, artist, "Gone"))
    .run();
  bucket = fakeBucket();
});

afterEach(() => vi.restoreAllMocks());

const NIGHT = Date.UTC(2026, 11, 15, 3, 0, 0);

async function scheduled(cron: string, at = NIGHT) {
  const pending: Promise<unknown>[] = [];
  const ctx = { waitUntil: (promise: Promise<unknown>) => pending.push(promise), passThroughOnException() {} };
  await worker.scheduled!(
    { cron, scheduledTime: at, noRetry() {} } as ScheduledController,
    env,
    ctx as unknown as ExecutionContext,
  );
  await Promise.all(pending);
}

const rows = async () => {
  const all: Record<string, unknown[]> = {};
  for (const table of BACKUP_TABLES)
    all[table] = (await env.DB.prepare(`SELECT * FROM "${table}" ORDER BY rowid`).all()).results;
  return all;
};
const counters = async () =>
  (await env.DB.prepare(`SELECT name, seq FROM sqlite_sequence WHERE name = 'tracks'`).all()).results;

async function gunzip(bytes: Uint8Array): Promise<string> {
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
}

async function statements(): Promise<string[]> {
  const all: string[] = [];
  for await (const statement of dumpStatements(env.DB)) all.push(statement);
  return all;
}

describe("the nightly backup", () => {
  it("puts the dump, gzipped, under backups/d1, named for the night", async () => {
    const expected = await statements();

    await scheduled("0 3 * * *");

    const stored = bucket.object("backups/d1/2026-12-15.sql.gz");
    expect(stored?.headers.get("content-type")).toBe("application/gzip");
    const sql = await gunzip(stored!.bytes);
    expect(sql.startsWith("-- synthwaves D1 backup, 2026-12-15.")).toBe(true);
    expect(sql.endsWith(`${expected.join("\n")}\n`)).toBe(true);
  });

  it("is a dump that loads back into the empty tables as every row, id counter and search entry", async () => {
    const before = await rows();
    const counted = await counters();
    const dump = await statements();
    await resetLibrary();
    await env.DB.prepare(`DELETE FROM sqlite_sequence`).run();

    for (const statement of dump) await env.DB.prepare(statement).run();

    expect(await rows()).toEqual(before);
    expect(await counters()).toEqual(counted);
    expect(
      (await env.DB.prepare(`SELECT track_id FROM tracks_search WHERE tracks_search MATCH 'Burial'`).all()).results,
    ).toEqual([{ track_id: track }]);
  });

  it("deletes the dump from a week before", async () => {
    await scheduled("0 3 * * *");

    expect(bucket.requests).toContainEqual({
      method: "DELETE",
      path: bucket.pathOf("backups/d1/2026-12-08.sql.gz"),
    });
  });

  it("holds every table, unless the table rebuilds itself", async () => {
    const { results } = await env.DB.prepare(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\' AND name NOT LIKE 'd1_%' AND name NOT LIKE 'tracks_search_%' ORDER BY name`,
    ).all<{ name: string }>();

    expect([...BACKUP_TABLES, ...UNBACKED_TABLES].sort()).toEqual(results.map(({ name }) => name));
  });

  it("runs only at 3am", async () => {
    await scheduled("* * * * *");
    await scheduled("17 * * * *");

    expect(bucket.objects.size).toBe(0);
  });
});
