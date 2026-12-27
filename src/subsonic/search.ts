import { count } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { inIds } from "../db/id-list";
import { literal } from "../db/literal";
import { albums } from "../db/schema";
import { toI } from "../lib/ruby";
import { albumListIds } from "./album-list";
import { ok } from "./envelope";
import { albumEntries, songEntries } from "./entries";
import type { Request } from "./methods";
import type { SubsonicParams } from "./params";
import type { XmlHash } from "./xml";

// search_controller.rb. Each query is the statement Rails runs, with no ORDER BY, so rows come
// in the plan's order: artists by name through (user_id, name), songs by id through attachments.
export async function getSearch3({ db, user, params }: Request): Promise<XmlHash> {
  const pattern = `%${params.get("query") ?? ""}%`;
  return ok({
    searchResult3: {
      artist: await artistMatches(db, user.id, pattern, countOf(params, "artistCount")),
      album: await albumMatches(db, user.id, pattern, countOf(params, "albumCount")),
      song: await songMatches(db, user.id, pattern, countOf(params, "songCount")),
    },
  });
}

// (params[:x] || 20).to_i, unclamped: SQLite reads a negative LIMIT as no limit.
const countOf = (params: SubsonicParams, name: string) => toI(params.get(name) ?? "20");

async function artistMatches(db: D1Database, userId: number, pattern: string, limit: number) {
  const rows = await db
    .prepare(
      `SELECT "artists".* FROM "artists" WHERE "artists"."user_id" = ${literal(userId)} AND (name LIKE ${literal(pattern)}) LIMIT ${literal(limit)}`,
    )
    .all<{ id: number; name: string }>();
  const ids = rows.results.map((artist) => artist.id);
  if (ids.length === 0) return [];
  const counts = await drizzle(db)
    .select({ artistId: albums.artistId, albums: count() })
    .from(albums)
    .where(inIds(albums.artistId, ids))
    .groupBy(albums.artistId);
  const albumCount = new Map(counts.map((row) => [row.artistId, row.albums]));
  return rows.results.map((artist) => ({
    id: String(artist.id),
    name: artist.name,
    albumCount: albumCount.get(artist.id) ?? 0,
  }));
}

// with_streamable_tracks.includes(:artist, :tracks).where("albums.title LIKE ?").limit(n): an
// eager load with no ORDER BY, paged in Rails' two steps.
async function albumMatches(db: D1Database, userId: number, pattern: string, limit: number) {
  const shape = { byArtist: false, filter: `AND (albums.title LIKE ${literal(pattern)})`, orderBy: "" };
  const ids = await albumListIds(db, shape, { userId, size: limit, offset: 0, includeEmpty: false });
  return albumEntries(db, ids);
}

// tracks.streamable.where("title LIKE ?").limit(n), in the plan's order.
async function songMatches(db: D1Database, userId: number, pattern: string, limit: number) {
  const rows = await db
    .prepare(
      `SELECT "tracks".* FROM "tracks" INNER JOIN "active_storage_attachments"
        ON "active_storage_attachments"."record_type" = 'Track' AND "active_storage_attachments"."name" = 'audio_file'
        AND "active_storage_attachments"."record_id" = "tracks"."id"
       WHERE "tracks"."user_id" = ${literal(userId)} AND (title LIKE ${literal(pattern)}) LIMIT ${literal(limit)}`,
    )
    .raw<[number, ...unknown[]]>();
  return songEntries(
    db,
    userId,
    rows.map(([id]) => id),
  );
}
