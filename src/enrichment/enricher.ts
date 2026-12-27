import { railsTimestamp } from "../lib/rails-time";
import { blank } from "../lib/ruby";
import { cleanForSearch } from "../youtube/parsers";
import { lengthLikeness, likeness, normalize } from "./likeness";
import { MusicBrainz, MusicBrainzError, type Recording, type Release } from "./musicbrainz";
import { ownedStatement, type Claim } from "./claims";
import { runWork, RUN_BUDGET_MS, type WorkResult } from "./work-run";

// MusicBrainzEnrichmentJob, on manual runs and the Worker's fallback cron (work-run.ts): each track waiting (pending_work's
// musicbrainz), and then Apple Music's turn (apple_music), as the enricher's ensure queues it.
// - When MusicBrainz is unavailable (it refused three times running, or couldn't be reached; see
//   musicbrainz.ts), the track waits for the next run, as the job's retry_on meant.
// - Any other error marks it failed at once, as the enricher's rescue does.
export async function enrichWaitingTracks(env: Env, { budgetMs = RUN_BUDGET_MS } = {}): Promise<void> {
  const db = env.DB;
  const musicBrainz = new MusicBrainz(env);
  await runWork(db, {
    kind: "musicbrainz",
    next: "apple_music",
    budgetMs,
    enrich: async (id, claim) => {
      const track = await trackOf(db, id);
      return track ? enrich(db, musicBrainz, track, claim) : null;
    },
    fail: async (id, reason, claim) => [failed(db, id, reason, claim)],
  });
}

interface Track {
  id: number;
  user_id: number;
  title: string;
  isrc: string | null;
  duration: number | null;
  release_year: number | null;
  artist_id: number;
  album_id: number;
  artist: string;
  album: string;
  recently_matched: number;
}

const trackOf = (db: D1Database, id: number) =>
  db
    .prepare(
      `SELECT "t"."id", "t"."user_id", "t"."title", "t"."isrc", "t"."duration", "t"."release_year", "t"."artist_id", "t"."album_id",
        "ar"."name" AS "artist", "al"."title" AS "album",
        "t"."musicbrainz_enrichment_status" = 'matched' AND "t"."musicbrainz_enriched_at" > strftime('%Y-%m-%d %H:%M:%f', 'now', '-30 days') AS "recently_matched"
       FROM "tracks" "t" JOIN "artists" "ar" ON "ar"."id" = "t"."artist_id" JOIN "albums" "al" ON "al"."id" = "t"."album_id"
       WHERE "t"."id" = ?`,
    )
    .bind(id)
    .first<Track>();

// MusicBrainzEnricherService: a track matched in the last 30 days is left alone; otherwise the best
// match is filed, or the track is unmatched. Answers why MusicBrainz was unavailable, if it was.
async function enrich(db: D1Database, musicBrainz: MusicBrainz, track: Track, claim: Claim): Promise<WorkResult> {
  if (track.recently_matched) return { statements: [] };
  try {
    const match = bestMatch(track, await search(musicBrainz, track));
    const now = railsTimestamp(new Date());
    return {
      statements: match
        ? matched(db, track, match, now, claim)
        : [
            ownedStatement(
              db,
              claim,
              `UPDATE "tracks" SET "musicbrainz_enrichment_status" = 'unmatched', "musicbrainz_enriched_at" = ?, "updated_at" = ? WHERE "id" = ?`,
              [now, now, track.id],
            ),
          ],
    };
  } catch (error) {
    if (error instanceof MusicBrainzError) return { unavailable: error.message };
    return { statements: [failed(db, track.id, (error as Error).message, claim)] };
  }
}

function failed(db: D1Database, trackId: number, reason: string, claim: Claim): D1PreparedStatement {
  console.error(`MusicBrainzEnricherService failed for track ${trackId}: ${reason}`);
  return ownedStatement(
    db,
    claim,
    `UPDATE "tracks" SET "musicbrainz_enrichment_status" = 'failed', "updated_at" = ? WHERE "id" = ?`,
    [railsTimestamp(new Date()), trackId],
  );
}

// MusicBrainzMatcherService#search_results: by ISRC when the track has one and it finds anything, else by
// the artist and title, cleaned of brackets and noise.
async function search(musicBrainz: MusicBrainz, track: Track): Promise<Recording[]> {
  if (track.isrc !== null && !blank(track.isrc)) {
    const found = await musicBrainz.searchByIsrc(track.isrc);
    if (found.length > 0) return found;
  }
  return musicBrainz.searchRecording(cleanForSearch(track.artist), cleanForSearch(track.title));
}

// The highest score, if it reaches 0.6: the title counts 0.4, the artist 0.3, the duration 0.2 and the
// track number 0.1 (always half, as in Rails).
const CONFIDENCE_THRESHOLD = 0.6;

function bestMatch(track: Track, results: Recording[]): Recording | null {
  let best: { result: Recording; score: number } | null = null;
  for (const result of results) {
    const score =
      likeness(track.title, result.title) * 0.4 +
      likeness(track.artist, result.artistName) * 0.3 +
      lengthLikeness(track.duration, result.durationMs) * 0.2 +
      0.5 * 0.1;
    if (best === null || score > best.score) best = { result, score };
  }
  return best && best.score >= CONFIDENCE_THRESHOLD ? best.result : null;
}

// apply_match, in one transaction: the recording, the best release's year (unless the track has one),
// the first ten tags as genres (but "music"), the album's release and the artist's id.
const GENERIC_TAGS = ["music"];

function matched(db: D1Database, track: Track, match: Recording, now: string, claim: Claim): D1PreparedStatement[] {
  const release = bestRelease(track.album, match.releases);
  const year = release?.date && !blank(release.date) ? Number.parseInt(release.date.slice(0, 4), 10) || 0 : null;
  const genres = match.tags
    .slice(0, 10)
    .map((name) => name.trim().toLowerCase())
    .filter((name) => !GENERIC_TAGS.includes(name));
  return [
    ownedStatement(
      db,
      claim,
      `UPDATE "tracks" SET "musicbrainz_recording_id" = ?, "musicbrainz_enrichment_status" = 'matched', "musicbrainz_enriched_at" = ?,
       "release_year" = coalesce("release_year", ?), "updated_at" = ? WHERE "id" = ?`,
      [match.mbid, now, year, now, track.id],
    ),
    ...genres.flatMap((name) => [
      ownedStatement(
        db,
        claim,
        `INSERT OR IGNORE INTO "tags" ("name", "tag_type", "created_at", "updated_at")
         SELECT ?, 'genre', ?, ? WHERE 1=1`,
        [name, now, now],
      ),
      ownedStatement(
        db,
        claim,
        `INSERT OR IGNORE INTO "taggings" ("tag_id", "taggable_type", "taggable_id", "user_id", "created_at", "updated_at")
         SELECT "id", 'Track', ?, ?, ?, ? FROM "tags" WHERE "name" = ? AND "tag_type" = 'genre'`,
        [track.id, track.user_id, now, now, name],
      ),
    ]),
    ...(release?.mbid && !blank(release.mbid)
      ? [
          ownedStatement(
            db,
            claim,
            `UPDATE "albums" SET "musicbrainz_release_id" = ?, "updated_at" = ? WHERE "id" = ?`,
            [release.mbid, now, track.album_id],
          ),
        ]
      : []),
    ...(match.artistMbid && !blank(match.artistMbid)
      ? [
          ownedStatement(
            db,
            claim,
            `UPDATE "artists" SET "musicbrainz_artist_id" = ?, "updated_at" = ? WHERE "id" = ?`,
            [match.artistMbid, now, track.artist_id],
          ),
        ]
      : []),
  ];
}

// best_release: the release titled as the album, else the earliest dated one, else the first.
function bestRelease(albumTitle: string, releases: Release[]): Release | null {
  if (releases.length === 0) return null;
  const album = normalize(albumTitle);
  const titled = releases.find((release) => normalize(release.title) === album);
  if (titled) return titled;
  const dated = releases.filter((release) => release.date && !blank(release.date));
  if (dated.length > 0)
    return dated.reduce((earliest, release) => (release.date! < earliest.date! ? release : earliest));
  return releases[0]!;
}

// Lower case, letters, digits and spaces only, single-spaced.
