import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { enrichWaitingTracks } from "../../src/enrichment/enricher";
import worker from "../../src/index";
import { fakeNetwork } from "../support/network";
import { createAlbum, createArtist, createTrack, resetLibrary } from "../support/library";
import { sendJson, sendMultipart } from "../support/rest";
import { createListener } from "../support/subsonic";

let listener: number;
let artist: number;
let album: number;
let track: number;
let requests: URL[];
let answers: (() => Response)[];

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
    if (url.host !== "musicbrainz.org") return null;
    expect(request.headers.get("user-agent")).toBe("SynthwavesFM/1.0 (https://synthwaves.fm)");
    requests.push(url);
    return (answers.shift() ?? (() => Response.json({ recordings: [] })))();
  });
});

afterEach(() => vi.restoreAllMocks());

const RECORDING = {
  id: "rec-1",
  title: "Archangel",
  length: 238000,
  "artist-credit": [{ name: "Burial", artist: { id: "art-1", name: "Burial" } }],
  tags: [
    { name: "dubstep", count: 5 },
    { name: "music", count: 9 },
    { name: "electronic", count: 2 },
    { name: "unloved", count: 0 },
  ],
  releases: [
    { id: "rel-2", title: "Archangel", date: "2007-10-01", country: "GB" },
    { id: "rel-1", title: "Untrue", date: "2007-11-05", country: "GB" },
  ],
};

const answer = (...recordings: unknown[]) => answers.push(() => Response.json({ recordings }));
const busy = (retryAfter: string) =>
  new Response('{"error": "The MusicBrainz web server is currently busy."}', {
    status: 503,
    headers: { "retry-after": retryAfter },
  });
const queue = (id = track) =>
  env.DB.prepare(
    `INSERT INTO pending_work (kind, record_type, record_id, created_at, updated_at) VALUES ('musicbrainz', 'Track', ?, '2026-12-15 00:00:00', '2026-12-15 00:00:00')`,
  )
    .bind(id)
    .run();
const trackRow = (id = track) =>
  env.DB.prepare(`SELECT * FROM tracks WHERE id = ?`).bind(id).first<Record<string, unknown>>();
const waiting = async () =>
  (await env.DB.prepare(`SELECT count(*) AS n FROM pending_work WHERE kind = 'musicbrainz'`).first<number>("n"))!;

// A cron run, as Cloudflare calls it, with no wait between requests unless one is given.
async function scheduled(cron: string, interval = "0") {
  const pending: Promise<unknown>[] = [];
  const ctx = { waitUntil: (promise: Promise<unknown>) => pending.push(promise), passThroughOnException() {} };
  await worker.scheduled!(
    { cron, scheduledTime: Date.now(), noRetry() {} } as ScheduledController,
    { ...env, MUSICBRAINZ_INTERVAL_MS: interval },
    ctx as unknown as ExecutionContext,
  );
  await Promise.all(pending);
}
const enrich = (interval = "0") => scheduled("*/5 * * * *", interval);

describe("a new track waits for MusicBrainz", () => {
  it("when an app uploads it", async () => {
    const form = new FormData();
    form.append("audio_file", new File([new Uint8Array([1, 2, 3])], "Archangel.mp3"));

    await sendMultipart("POST", "/api/v1/tracks", form);

    expect(await waiting()).toBe(1);
  });

  it("when an app files it from its details", async () => {
    await sendJson("POST", "/api/v1/tracks", { track: { title: "Endorphin", album_id: album, artist_id: artist } });

    expect(await waiting()).toBe(1);
  });

  it("and the Mac worker is never offered it", async () => {
    await queue();

    expect((await sendJson("GET", "/api/import/work")).body).toEqual({ work: [] });
    expect(await waiting()).toBe(1);
  });
});

describe("the five-minute MusicBrainz run", () => {
  it("searches by the artist and title, cleaned and escaped, as MusicBrainzService does", async () => {
    await env.DB.prepare(`UPDATE tracks SET title = 'What? (Live) [HD]' WHERE id = ?`).bind(track).run();
    await queue();

    await enrich();

    expect(requests.map((url) => [url.pathname, Object.fromEntries(url.searchParams)])).toEqual([
      ["/ws/2/recording", { query: 'artist:"Burial" AND recording:"What\\?"', limit: "5", fmt: "json" }],
    ]);
  });

  it("files a match: the recording, its best release's year and id, its genres and the artist's id", async () => {
    answer(RECORDING);
    await queue();

    await enrich();

    expect(await trackRow()).toMatchObject({
      musicbrainz_recording_id: "rec-1",
      musicbrainz_enrichment_status: "matched",
      musicbrainz_enriched_at: expect.stringMatching(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{6}$/),
      release_year: 2007,
    });
    const genres = await env.DB.prepare(
      `SELECT tags.name FROM taggings JOIN tags ON tags.id = taggings.tag_id
        WHERE taggable_type = 'Track' AND taggable_id = ? AND taggings.user_id = ? AND tags.tag_type = 'genre' ORDER BY taggings.id`,
    )
      .bind(track, listener)
      .all();
    expect(genres.results).toEqual([{ name: "dubstep" }, { name: "electronic" }]);
    expect(await env.DB.prepare(`SELECT musicbrainz_release_id FROM albums WHERE id = ?`).bind(album).first()).toEqual({
      musicbrainz_release_id: "rel-1",
    });
    expect(await env.DB.prepare(`SELECT musicbrainz_artist_id FROM artists WHERE id = ?`).bind(artist).first()).toEqual(
      { musicbrainz_artist_id: "art-1" },
    );
    expect(await waiting()).toBe(0);
  });

  it("keeps a release year the track has, and takes the earliest dated release when no title matches", async () => {
    await env.DB.prepare(`UPDATE albums SET title = 'Something Else' WHERE id = ?`).bind(album).run();
    await env.DB.prepare(`UPDATE tracks SET release_year = 1999 WHERE id = ?`).bind(track).run();
    answer(RECORDING);
    await queue();

    await enrich();

    expect((await trackRow())!.release_year).toBe(1999);
    expect(await env.DB.prepare(`SELECT musicbrainz_release_id FROM albums WHERE id = ?`).bind(album).first()).toEqual({
      musicbrainz_release_id: "rel-2",
    });
  });

  it("marks the track unmatched when no recording scores 0.6", async () => {
    answer({ ...RECORDING, title: "Ghost Hardware", "artist-credit": [{ name: "Someone Else", artist: { id: "x" } }] });
    await queue();

    await enrich();

    expect(await trackRow()).toMatchObject({
      musicbrainz_enrichment_status: "unmatched",
      musicbrainz_recording_id: null,
      musicbrainz_enriched_at: expect.any(String),
    });
  });

  it("searches by ISRC first, and stops there when it finds a recording", async () => {
    await env.DB.prepare(`UPDATE tracks SET isrc = 'GBBLY0700001' WHERE id = ?`).bind(track).run();
    answer(RECORDING);
    await queue();

    await enrich();

    expect(requests.map((url) => url.searchParams.get("query"))).toEqual(['isrc:"GBBLY0700001"']);
    expect((await trackRow())!.musicbrainz_enrichment_status).toBe("matched");
  });

  it("waits as long as MusicBrainz asks and tries again when it is busy", async () => {
    answers.push(() => busy("0"));
    answer(RECORDING);
    await queue();

    await enrich();

    expect(requests).toHaveLength(2);
    expect((await trackRow())!.musicbrainz_enrichment_status).toBe("matched");
  });

  it("keeps the work when MusicBrainz refuses three times running, counts the try, and stops the run", async () => {
    const second = await createTrack(listener, album, artist, "Near Dark");
    await queue();
    await queue(second);
    answers.push(
      () => busy("0"),
      () => new Response("slow down", { status: 429, headers: { "retry-after": "0" } }),
      () => new Response("The MusicBrainz web server is currently busy.", { status: 503 }),
    );

    await enrich();

    expect(requests).toHaveLength(3);
    expect((await trackRow())!.musicbrainz_enrichment_status).toBeNull();
    expect(
      (await env.DB.prepare(`SELECT record_id, attempts, last_error FROM pending_work ORDER BY id`).all()).results,
    ).toEqual([
      {
        record_id: track,
        attempts: 1,
        last_error: "MusicBrainz API error (503): The MusicBrainz web server is currently busy.",
      },
      { record_id: second, attempts: 0, last_error: null },
    ]);
  });

  it("counts a connection that keeps failing as MusicBrainz being unavailable", async () => {
    const lost = () => {
      throw new TypeError("Network connection lost.");
    };
    answers.push(lost, lost, lost);
    await queue();

    await enrich();

    expect(await env.DB.prepare(`SELECT attempts, last_error FROM pending_work`).first()).toEqual({
      attempts: 1,
      last_error: "MusicBrainz API connection error: Network connection lost.",
    });
  });

  it("tries the tracks tried least first, so one that keeps failing can't hold up the rest", async () => {
    const second = await createTrack(listener, album, artist, "Near Dark");
    await queue();
    await env.DB.prepare(`UPDATE pending_work SET attempts = 2`).run();
    await queue(second);

    await enrich();

    expect(requests.map((url) => url.searchParams.get("query"))).toEqual([
      'artist:"Burial" AND recording:"Near Dark"',
      'artist:"Burial" AND recording:"Archangel"',
    ]);
  });

  it("marks the track failed after its tenth unavailable try", async () => {
    await queue();
    await env.DB.prepare(`UPDATE pending_work SET attempts = 9`).run();
    answers.push(
      () => busy("0"),
      () => busy("0"),
      () => busy("0"),
    );

    await enrich();

    expect(await trackRow()).toMatchObject({ musicbrainz_enrichment_status: "failed", musicbrainz_enriched_at: null });
    expect(await waiting()).toBe(0);
  });

  it("marks the track failed at once when MusicBrainz rejects its search, and goes on", async () => {
    const second = await createTrack(listener, album, artist, "Near Dark");
    await queue();
    await queue(second);
    answers.push(() => new Response("Invalid query", { status: 400 }));

    await enrich();

    expect((await trackRow())!.musicbrainz_enrichment_status).toBe("failed");
    expect((await trackRow(second))!.musicbrainz_enrichment_status).toBe("unmatched");
    expect(await waiting()).toBe(0);
  });

  it("marks the track failed at once on any other error, as the enricher's rescue does", async () => {
    answers.push(() => new Response("<html>not json</html>", { status: 200 }));
    await queue();

    await enrich();

    expect((await trackRow())!.musicbrainz_enrichment_status).toBe("failed");
    expect(await waiting()).toBe(0);
  });

  it("stops when the run's time is spent, so the next run doesn't overlap it", async () => {
    const second = await createTrack(listener, album, artist, "Near Dark");
    await queue();
    await queue(second);

    await enrichWaitingTracks({ ...env, MUSICBRAINZ_INTERVAL_MS: "30" }, { budgetMs: 10 });

    expect(requests).toHaveLength(1);
    expect(await waiting()).toBe(1);
  });

  it("skips a track matched in the last 30 days", async () => {
    await env.DB.prepare(
      `UPDATE tracks SET musicbrainz_enrichment_status = 'matched', musicbrainz_enriched_at = strftime('%Y-%m-%d %H:%M:%f000', 'now', '-29 days') WHERE id = ?`,
    )
      .bind(track)
      .run();
    await queue();

    await enrich();

    expect(requests).toEqual([]);
    expect(await waiting()).toBe(0);
  });

  it("waits between requests, as MusicBrainz asks", async () => {
    const second = await createTrack(listener, album, artist, "Near Dark");
    await queue();
    await queue(second);
    const times: number[] = [];
    answers.push(
      () => (times.push(Date.now()), Response.json({ recordings: [] })),
      () => (times.push(Date.now()), Response.json({ recordings: [] })),
    );

    await enrich("40");

    expect(times).toHaveLength(2);
    expect(times[1]! - times[0]!).toBeGreaterThanOrEqual(40);
  });

  it("takes at most 25 tracks per run", async () => {
    for (let i = 0; i < 26; i++) await queue();

    await enrich();

    expect(await waiting()).toBe(1);
  });

  it("leaves the hourly purge's run alone", async () => {
    await queue();

    await scheduled("17 * * * *");

    expect(await waiting()).toBe(1);
  });
});
