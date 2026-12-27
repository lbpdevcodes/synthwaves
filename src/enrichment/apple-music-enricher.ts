import { railsTimestamp } from "../lib/rails-time";
import { blank } from "../lib/ruby";
import { cleanForSearch } from "../youtube/parsers";
import { AppleMusic, AppleMusicError, appleMusicKeys, type Song } from "./apple-music";
import { lengthLikeness, likeness } from "./likeness";
import { ownedStatement, type Claim } from "./claims";
import { runWork, RUN_BUDGET_MS, type WorkResult } from "./work-run";

// AppleMusicEnrichmentJob (TrackEnricherService), on manual runs and the fallback cron beside MusicBrainz: each track
// MusicBrainz is done with (pending_work's apple_music). While the APPLE_MUSIC_* keys aren't set, the
// work waits, where Rails would mark every track failed.
// - When Apple Music is unavailable (apple-music.ts), the work waits for the next run.
// - Any other error marks the track failed at once, as the enricher's rescue does.
// - Rails then guesses the track's language from its lyrics (LanguageDetectorService, with the
//   whatlanguage gem). That isn't ported: only the web UI's language filter reads it, and no artist has
//   the storefront its fallback reads.
export async function enrichFromAppleMusic(env: Env, { budgetMs = RUN_BUDGET_MS } = {}): Promise<void> {
  const keys = appleMusicKeys(env);
  if (!keys) return;
  const db = env.DB;
  const appleMusic = new AppleMusic(keys);
  await runWork(db, {
    kind: "apple_music",
    budgetMs,
    enrich: async (id, claim) => {
      const track = await trackOf(db, id);
      return track ? enrich(db, appleMusic, track, claim) : null;
    },
    fail: async (id, reason, claim) => [failed(db, id, reason, claim)],
  });
}

interface Track {
  id: number;
  title: string;
  artist: string;
  isrc: string | null;
  duration: number | null;
  track_number: number | null;
  release_year: number | null;
  recently_matched: number;
}

const trackOf = (db: D1Database, id: number) =>
  db
    .prepare(
      `SELECT "t"."id", "t"."title", "ar"."name" AS "artist", "t"."isrc", "t"."duration", "t"."track_number", "t"."release_year",
        "t"."enrichment_status" = 'matched' AND "t"."enriched_at" > strftime('%Y-%m-%d %H:%M:%f', 'now', '-30 days') AS "recently_matched"
       FROM "tracks" "t" JOIN "artists" "ar" ON "ar"."id" = "t"."artist_id" WHERE "t"."id" = ?`,
    )
    .bind(id)
    .first<Track>();

// A track matched in the last 30 days is left alone; otherwise the best match is filed, or the track is
// unmatched. Answers why Apple Music was unavailable, if it was.
async function enrich(db: D1Database, appleMusic: AppleMusic, track: Track, claim: Claim): Promise<WorkResult> {
  if (track.recently_matched) return { statements: [] };
  try {
    const songs = await appleMusic.searchSong(cleanForSearch(track.artist), cleanForSearch(track.title));
    const match = bestMatch(track, songs);
    const now = railsTimestamp(new Date());
    return {
      statements: [
        match
          ? matched(db, track, match, now, claim)
          : ownedStatement(
              db,
              claim,
              `UPDATE "tracks" SET "enrichment_status" = 'unmatched', "enriched_at" = ?, "updated_at" = ? WHERE "id" = ?`,
              [now, now, track.id],
            ),
      ],
    };
  } catch (error) {
    if (error instanceof AppleMusicError) return { unavailable: error.message };
    return { statements: [failed(db, track.id, (error as Error).message, claim)] };
  }
}

function failed(db: D1Database, trackId: number, reason: string, claim: Claim): D1PreparedStatement {
  console.error(`TrackEnricherService failed for track ${trackId}: ${reason}`);
  return ownedStatement(
    db,
    claim,
    `UPDATE "tracks" SET "enrichment_status" = 'failed', "updated_at" = ? WHERE "id" = ?`,
    [railsTimestamp(new Date()), trackId],
  );
}

// The highest score, if it reaches 0.6: the title counts 0.4, the artist 0.3, the length 0.2 and the
// track number 0.1. On a tie the first song wins.
const CONFIDENCE_THRESHOLD = 0.6;

function bestMatch(track: Track, songs: Song[]): Song | null {
  let best: { song: Song; score: number } | null = null;
  for (const song of songs) {
    const score =
      likeness(track.title, song.name) * 0.4 +
      likeness(track.artist, song.artistName) * 0.3 +
      lengthLikeness(track.duration, song.durationMs) * 0.2 +
      trackNumberLikeness(track, song) * 0.1;
    if (best === null || score > best.score) best = { song, score };
  }
  return best && best.score >= CONFIDENCE_THRESHOLD ? best.song : null;
}

const trackNumberLikeness = (track: Track, song: Song) =>
  track.track_number === null || song.trackNumber === null ? 0.5 : track.track_number === song.trackNumber ? 1.0 : 0.0;

// apply_match: the song's id and rating, and its ISRC and year where the track has none.
function matched(db: D1Database, track: Track, song: Song, now: string, claim: Claim): D1PreparedStatement {
  const isrc =
    (track.isrc === null || blank(track.isrc)) && song.isrc !== null && !blank(song.isrc) ? song.isrc : track.isrc;
  return ownedStatement(
    db,
    claim,
    `UPDATE "tracks" SET "apple_music_id" = ?, "content_rating" = ?, "enrichment_status" = 'matched', "enriched_at" = ?,
     "isrc" = ?, "release_year" = ?, "updated_at" = ? WHERE "id" = ?`,
    [
      song.appleMusicId,
      song.contentRating,
      now,
      isrc,
      track.release_year ?? releaseYear(song.releaseDate),
      now,
      track.id,
    ],
  );
}

// parse_release_year: Date.parse's year, which takes a whole date ("2007-11-05") and refuses a bare year.
function releaseYear(date: string | null): number | null {
  const parts = /^\s*(\d{4})-(\d{2})-(\d{2})/.exec(date ?? "");
  if (!parts) return null;
  const [year, month, day] = parts.slice(1).map(Number) as [number, number, number];
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day ? year : null;
}
