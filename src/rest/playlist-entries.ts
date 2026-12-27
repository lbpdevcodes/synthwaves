import type { Context } from "hono";
import { idLiterals } from "../db/id-list";
import { literal } from "../db/literal";
import { integerForWhere, toI } from "../lib/ruby";
import type { SignedIn } from "./authentication";
import { RailsCrash, type ParamValue } from "./rails-params";
import type { PlaylistTrackRow } from "./serializers";

// Playlist's entry methods, as Rails runs them. Each runs as one D1 batch, a transaction; a batch
// counts as one query against D1's per-invocation limit, however many statements it holds.

// current_user.tracks.where(id: track_ids), ordered by track_ids.map(&:to_i), repeats kept. A
// track_ids that isn't a list, or holds something with no to_i (true, a list, a hash), is the
// NoMethodError Rails answers 500 for.
export async function tracksNamed(c: Context<SignedIn>, trackIds: ParamValue): Promise<number[]> {
  if (!Array.isArray(trackIds)) throw new RailsCrash("track_ids is not a list");
  const ids = trackIds.map((id) => {
    if (typeof id === "number") return { wanted: Math.trunc(id), lookup: Math.trunc(id) };
    if (typeof id === "string") return { wanted: toI(id), lookup: integerForWhere(id) };
    throw new RailsCrash("a track id with no to_i");
  });
  const lookup = ids.map((id) => id.lookup).filter((id): id is number => Number.isSafeInteger(id));
  const { results } = await c.env.DB.prepare(
    `SELECT "tracks"."id" FROM "tracks" WHERE "tracks"."user_id" = ${literal(c.get("user").id)} AND "tracks"."id" IN (${idLiterals(lookup)})`,
  ).all<{ id: number }>();
  const found = new Set(results.map((track) => track.id));
  return ids.map((id) => id.wanted).filter((id) => found.has(id));
}

// Playlist#add_tracks: the tracks not in the playlist before the call, numbered on from its highest
// position (not its count: positions can have gaps), in the order given, so a track given twice goes
// in twice. Each entry bumps the counter cache, which leaves updated_at alone. Answers how many it added.
export async function addTracks(db: D1Database, playlistId: number, trackIds: number[], now: string) {
  const inPlaylist = `"playlist_tracks"."playlist_id" = ${literal(playlistId)}`;
  const [highest, { results }] = await Promise.all([
    highestPosition(db, playlistId),
    db
      .prepare(
        `SELECT "playlist_tracks"."track_id" FROM "playlist_tracks" WHERE ${inPlaylist} AND "playlist_tracks"."track_id" IN (${idLiterals(trackIds)})`,
      )
      .all<{ track_id: number }>(),
  ]);
  const existing = new Set(results.map((entry) => entry.track_id));
  const adding = trackIds.filter((id) => !existing.has(id));
  if (adding.length) await db.batch(insertEntries(db, playlistId, adding, highest + 1, now));
  return adding.length;
}

// Playlist#add_track: the track after the highest position, unless it is in the playlist. Answers
// whether it added it.
export async function addTrack(db: D1Database, playlistId: number, trackId: number, now: string) {
  const present = await db
    .prepare(
      `SELECT 1 AS one FROM "playlist_tracks" WHERE "playlist_tracks"."playlist_id" = ? AND "playlist_tracks"."track_id" = ? LIMIT 1`,
    )
    .bind(playlistId, trackId)
    .first();
  if (present) return false;
  await db.batch(insertEntries(db, playlistId, [trackId], (await highestPosition(db, playlistId)) + 1, now));
  return true;
}

// Playlist#remove_track: the entry goes, and each later entry moves up one, gaps and all. The later
// entries pass through negatives, since the unique (playlist_id, position) index is checked row by row;
// the second UPDATE flips every negative position in the playlist, as Rails' does.
export async function removeTrack(db: D1Database, entry: PlaylistTrackRow) {
  const inPlaylist = `"playlist_tracks"."playlist_id" = ${literal(entry.playlist_id)}`;
  await db.batch([
    db.prepare(`DELETE FROM "playlist_tracks" WHERE "playlist_tracks"."id" = ?`).bind(entry.id),
    counterChange(db, entry.playlist_id, -1),
    db.prepare(
      `UPDATE "playlist_tracks" SET position = -(position - 1) WHERE ${inPlaylist} AND (position > ${literal(entry.position)})`,
    ),
    db.prepare(`UPDATE "playlist_tracks" SET position = -position WHERE ${inPlaylist} AND (position < 0)`),
  ]);
}

const highestPosition = async (db: D1Database, playlistId: number) =>
  (await db
    .prepare(
      `SELECT MAX("playlist_tracks"."position") AS highest FROM "playlist_tracks" WHERE "playlist_tracks"."playlist_id" = ?`,
    )
    .bind(playlistId)
    .first<number | null>("highest")) ?? 0;

export const insertEntries = (db: D1Database, playlistId: number, trackIds: number[], from: number, now: string) => [
  ...trackIds.map((trackId, index) =>
    db
      .prepare(
        `INSERT INTO "playlist_tracks" ("playlist_id", "track_id", "position", "created_at", "updated_at") VALUES (?, ?, ?, ?, ?)`,
      )
      .bind(playlistId, trackId, from + index, now, now),
  ),
  counterChange(db, playlistId, trackIds.length),
];

// The counter cache's UPDATE, which leaves updated_at alone.
export const counterChange = (db: D1Database, playlistId: number, by: number) =>
  db
    .prepare(
      `UPDATE "playlists" SET "playlist_tracks_count" = COALESCE("playlist_tracks_count", 0) + ? WHERE "playlists"."id" = ?`,
    )
    .bind(by, playlistId);

// Playlist#reorder!: entry i goes to position i + 1, by way of -(i + 1), so the unique
// (playlist_id, position) index never sees two entries on one position. Ids from another playlist
// change nothing.
export async function reorder(db: D1Database, playlistId: number, entryIds: number[]) {
  const moves = (sign: number) =>
    entryIds.map((id, index) =>
      db
        .prepare(
          `UPDATE "playlist_tracks" SET "position" = ? WHERE "playlist_tracks"."playlist_id" = ? AND "playlist_tracks"."id" = ?`,
        )
        .bind(sign * (index + 1), playlistId, id),
    );
  if (entryIds.length) await db.batch([...moves(-1), ...moves(1)]);
}

// Playlist#shuffle!: the entries in a random order, saved through reorder.
export async function shuffle(db: D1Database, playlistId: number) {
  const { results } = await db
    .prepare(
      `SELECT "playlist_tracks"."id" FROM "playlist_tracks" WHERE "playlist_tracks"."playlist_id" = ? ORDER BY "playlist_tracks"."position" ASC`,
    )
    .bind(playlistId)
    .all<{ id: number }>();
  await reorder(db, playlistId, shuffledOrder(results.map((entry) => entry.id)));
}

// Array#shuffle (Fisher-Yates), then rotated by one when it came out as it was, so with two or more
// entries a shuffle always changes the order.
export function shuffledOrder(ids: number[], random: () => number = Math.random): number[] {
  const order = [...ids];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  const unchanged = order.every((id, index) => id === ids[index]);
  return unchanged && order.length ? [...order.slice(1), order[0]!] : order;
}

// PlaylistMergeService: the source's entries, by position, after the survivor's highest position,
// skipping tracks the survivor held before the merge (read once, so a track the source holds twice
// goes in twice); then the source and its entries go. One transaction.
export async function merge(db: D1Database, survivorId: number, sourceId: number, now: string) {
  const [held, highest, { results: entries }] = await Promise.all([
    db
      .prepare(`SELECT "playlist_tracks"."track_id" FROM "playlist_tracks" WHERE "playlist_tracks"."playlist_id" = ?`)
      .bind(survivorId)
      .all<{ track_id: number }>(),
    highestPosition(db, survivorId),
    db
      .prepare(
        `SELECT "playlist_tracks".* FROM "playlist_tracks" WHERE "playlist_tracks"."playlist_id" = ? ORDER BY "playlist_tracks"."position" ASC`,
      )
      .bind(sourceId)
      .all<PlaylistTrackRow>(),
  ]);
  const existing = new Set(held.results.map((entry) => entry.track_id));
  const adding = entries.map((entry) => entry.track_id).filter((id) => !existing.has(id));
  await db.batch([
    ...(adding.length ? insertEntries(db, survivorId, adding, highest + 1, now) : []),
    db.prepare(`DELETE FROM "playlist_tracks" WHERE "playlist_tracks"."playlist_id" = ?`).bind(sourceId),
    db.prepare(`DELETE FROM "playlists" WHERE "playlists"."id" = ?`).bind(sourceId),
  ]);
}
