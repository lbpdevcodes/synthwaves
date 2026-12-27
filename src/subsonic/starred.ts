import { count } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { idLiterals, inIds } from "../db/id-list";
import { literal } from "../db/literal";
import { albums } from "../db/schema";
import { iso8601 } from "../lib/rails-time";
import { ok } from "./envelope";
import { albumEntries, songEntries } from "./entries";
import type { Request } from "./methods";
import type { XmlHash } from "./xml";

type Starred = { favorable_id: number; created_at: string };

// interaction_controller.rb#get_starred2. Each list is Rails' own statement with no ORDER BY, which
// SQLite reads through the (user_id, favorable_type, favorable_id) index: in id order of what was
// starred. A favorite whose record is gone is skipped.
export async function getStarred2({ db, user }: Request): Promise<XmlHash> {
  return ok({
    starred2: {
      artist: await starredArtists(db, user.id),
      album: await starredAlbums(db, user.id),
      song: await starredSongs(db, user.id),
    },
  });
}

async function starredArtists(db: D1Database, userId: number): Promise<XmlHash[]> {
  const starred = await favoritesOf(db, userId, "Artist");
  const found = await db
    .prepare(`SELECT "artists"."id", "artists"."name" FROM "artists" WHERE "artists"."id" IN (${idsOf(starred)})`)
    .all<{ id: number; name: string }>();
  const names = new Map(found.results.map((artist) => [artist.id, artist.name]));
  const albumCounts = await albumCountsOf(db, [...names.keys()]);
  return starred
    .filter((f) => names.has(f.favorable_id))
    .map((f) => ({
      id: String(f.favorable_id),
      name: names.get(f.favorable_id)!,
      albumCount: albumCounts.get(f.favorable_id) ?? 0,
      starred: iso8601(f.created_at),
    }));
}

async function starredAlbums(db: D1Database, userId: number): Promise<XmlHash[]> {
  const favorites = await favoritesOf(db, userId, "Album");
  const starred = await kept(
    db,
    favorites,
    `SELECT "albums"."id" FROM "albums" WHERE "albums"."id" IN (${idsOf(favorites)})`,
  );
  return withStarred(await albumEntries(db, starred.map(favorableId)), starred);
}

// Only songs with audio.
async function starredSongs(db: D1Database, userId: number): Promise<XmlHash[]> {
  const favorites = await favoritesOf(db, userId, "Track");
  const playable = `SELECT "tracks"."id" FROM "tracks" WHERE "tracks"."id" IN (${idsOf(favorites)}) AND EXISTS
    (SELECT 1 FROM "active_storage_attachments" WHERE "active_storage_attachments"."record_type" = 'Track'
     AND "active_storage_attachments"."name" = 'audio_file' AND "active_storage_attachments"."record_id" = "tracks"."id")`;
  const starred = await kept(db, favorites, playable);
  return withStarred(await songEntries(db, userId, starred.map(favorableId)), starred);
}

async function favoritesOf(db: D1Database, userId: number, type: string): Promise<Starred[]> {
  const rows = await db
    .prepare(
      `SELECT "favorites".* FROM "favorites" WHERE "favorites"."user_id" = ${literal(userId)} AND "favorites"."favorable_type" = ${literal(type)}`,
    )
    .all<Starred>();
  return rows.results;
}

const favorableId = (f: Starred) => f.favorable_id;
const idsOf = (starred: Starred[]) => idLiterals(starred.map(favorableId));

// The favorites whose record the query, which selects ids, still finds.
async function kept(db: D1Database, starred: Starred[], query: string): Promise<Starred[]> {
  const found = new Set((await db.prepare(query).raw<[number]>()).map(([id]) => id));
  return starred.filter((f) => found.has(f.favorable_id));
}

const withStarred = (entries: XmlHash[], starred: Starred[]) =>
  entries.map((entry, i) => ({ ...entry, starred: iso8601(starred[i]!.created_at) }));

// Each artist's albums, all of them, as artist.albums.size counts them.
async function albumCountsOf(db: D1Database, artistIds: number[]): Promise<Map<number, number>> {
  if (artistIds.length === 0) return new Map();
  const counts = await drizzle(db)
    .select({ artistId: albums.artistId, albums: count() })
    .from(albums)
    .where(inIds(albums.artistId, artistIds))
    .groupBy(albums.artistId);
  return new Map(counts.map((row) => [row.artistId, row.albums]));
}
