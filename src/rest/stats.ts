import type { Context } from "hono";
import { literal } from "../db/literal";
import { toI } from "../lib/ruby";
import { railsTimestamp } from "../lib/rails-time";
import type { SignedIn } from "./authentication";
import { allParams } from "./request-params";
import { json } from "./respond";

// ListeningStatsService::RANGES, in days.
const RANGES = new Map<string, number | null>([
  ["week", 7],
  ["month", 30],
  ["year", 365],
  ["all_time", null],
]);

const DAY = 86_400_000;

// StatsController#show. Each statement is the services' own: ties in a count fall in SQLite's group
// order, and a float sum depends on the scan's order.
export async function showStats(c: Context<SignedIn>): Promise<Response> {
  const timeRange = (await allParams(c)).get("time_range") ?? "month";
  if (!RANGES.has(timeRange))
    return json({ error: `time_range must be one of: ${[...RANGES.keys()].join(", ")}` }, 422);
  const user = literal(c.get("user").id);
  const [library, listening] = await Promise.all([
    libraryStats(c.env.DB, user),
    listeningStats(c.env.DB, user, RANGES.get(timeRange)!),
  ]);
  return json({ library, listening: { time_range: timeRange, ...listening } });
}

const scalar = async (db: D1Database, sql: string) => (await db.prepare(sql).raw<[number | null]>())[0]![0];

// LibraryStatsService, over the user's music. top_genres is a hash in Rails; a JS object would put an
// integer-like genre first, which only the text of the answer would show.
async function libraryStats(db: D1Database, user: string) {
  const music = (table: string, joins = "") =>
    `FROM "${table}" INNER JOIN "artists" ON "artists"."id" = "${table}"."artist_id" ${joins}WHERE "${table}"."user_id" = ${user} AND "artists"."category" = 'music'`;
  const [tracks, albums, artists, duration, fileSize, average, genres] = await Promise.all([
    scalar(db, `SELECT COUNT(*) ${music("tracks")}`),
    scalar(db, `SELECT COUNT(*) ${music("albums")}`),
    scalar(db, `SELECT COUNT(*) FROM "artists" WHERE "artists"."user_id" = ${user} AND "artists"."category" = 'music'`),
    scalar(db, `SELECT SUM("tracks"."duration") ${music("tracks")}`),
    scalar(db, `SELECT SUM("tracks"."file_size") ${music("tracks")}`),
    scalar(db, `SELECT AVG("tracks"."duration") ${music("tracks")}`),
    db
      .prepare(
        `SELECT COUNT(*) AS "count_all", "albums"."genre" AS "albums_genre" ${music("tracks", `INNER JOIN "albums" ON "albums"."id" = "tracks"."album_id" `)} AND (albums.genre IS NOT NULL AND albums.genre != '') GROUP BY "albums"."genre" ORDER BY COUNT(*) DESC LIMIT 8`,
      )
      .all<{ count_all: number; albums_genre: string }>(),
  ]);
  return {
    track_count: tracks,
    album_count: albums,
    artist_count: artists,
    total_duration: duration ?? 0,
    total_file_size: fileSize ?? 0,
    avg_track_duration: average ?? 0,
    top_genres: Object.fromEntries(genres.results.map((row) => [row.albums_genre, row.count_all])),
  };
}

// ListeningStatsService: the user's plays joined to their track, artist and album, since the range's
// start (now less its days, in UTC) or all time.
async function listeningStats(db: D1Database, user: string, days: number | null) {
  const since =
    days === null ? "" : ` AND (play_histories.played_at >= '${railsTimestamp(new Date(Date.now() - days * DAY))}')`;
  const plays = `FROM "play_histories" INNER JOIN "tracks" ON "tracks"."id" = "play_histories"."track_id" INNER JOIN "artists" ON "artists"."id" = "tracks"."artist_id" INNER JOIN "albums" ON "albums"."id" = "tracks"."album_id" WHERE "play_histories"."user_id" = ${user}${since}`;
  const rows = async <Row>(sql: string) => (await db.prepare(sql).all<Row>()).results;
  const spread = async (format: string, size: number) => {
    const counts = Array<number>(size).fill(0);
    for (const row of await rows<{ slot: string | null; play_count: number }>(
      `SELECT strftime('${format}', play_histories.played_at) AS slot, COUNT(*) AS play_count ${plays} GROUP BY slot`,
    ))
      counts[toI(row.slot ?? "")] = row.play_count;
    return counts;
  };
  const [topTracks, topArtists, topGenres, totalPlays, listeningTime, hourly, daily, dates] = await Promise.all([
    rows<{ id: number; title: string; artist_name: string; play_count: number }>(
      `SELECT tracks.id, tracks.title, artists.name AS artist_name, COUNT(*) AS play_count ${plays} GROUP BY tracks.id, tracks.title, artists.name ORDER BY play_count DESC LIMIT 10`,
    ),
    rows<{ id: number; name: string; play_count: number }>(
      `SELECT artists.id, artists.name, COUNT(*) AS play_count ${plays} GROUP BY artists.id, artists.name ORDER BY play_count DESC LIMIT 10`,
    ),
    rows<{ genre: string; play_count: number }>(
      `SELECT albums.genre, COUNT(*) AS play_count ${plays} AND (albums.genre IS NOT NULL AND albums.genre != '') GROUP BY "albums"."genre" ORDER BY play_count DESC LIMIT 10`,
    ),
    scalar(db, `SELECT COUNT(*) ${plays}`),
    scalar(db, `SELECT SUM("tracks"."duration") ${plays}`),
    spread("%H", 24),
    spread("%w", 7),
    rows<{ play_date: string }>(
      `SELECT DISTINCT DATE(played_at) AS play_date FROM "play_histories" WHERE "play_histories"."user_id" = ${user} ORDER BY play_date DESC`,
    ),
  ]);
  const playDays = dates.map((row) => Date.parse(`${row.play_date}T00:00:00Z`) / DAY);
  return {
    total_plays: totalPlays,
    total_listening_time: listeningTime ?? 0,
    current_streak: currentStreak(playDays, Math.floor(Date.now() / DAY)),
    longest_streak: longestStreak(playDays),
    top_tracks: topTracks.map(({ id, title, artist_name, play_count }) => ({ id, title, artist_name, play_count })),
    top_artists: topArtists.map(({ id, name, play_count }) => ({ id, name, play_count })),
    top_genres: topGenres.map(({ genre, play_count }) => ({ genre, play_count })),
    hourly_distribution: hourly,
    daily_distribution: daily,
  };
}

// ListeningStatsService#current_streak, newest day first: it counts back from today, and steps over
// one missed day wherever a day is missing.
function currentStreak(days: number[], today: number): number {
  let streak = 0;
  let expected = today;
  for (const day of days) {
    if (day !== expected && day !== expected - 1) break;
    streak += 1;
    expected = day - 1;
  }
  return streak;
}

// ListeningStatsService#longest_streak: the longest run of consecutive days, 0 with none.
function longestStreak(days: number[]): number {
  if (days.length === 0) return 0;
  let longest = 1;
  let run = 1;
  for (let i = 1; i < days.length; i++) {
    run = days[i - 1]! - days[i]! === 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
  }
  return longest;
}
