import { asc, count, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { albums, artists } from "../db/schema";
import { ok } from "./envelope";
import type { Request } from "./methods";
import type { XmlHash } from "./xml";

export async function getIndexes({ db, user }: Request): Promise<XmlHash> {
  const rows = await drizzle(db)
    .select({ id: artists.id, name: artists.name })
    .from(artists)
    .where(eq(artists.userId, user.id))
    .orderBy(asc(artists.name));
  return ok({ indexes: { index: alphabetical(rows, (artist) => ({ id: String(artist.id), name: artist.name })) } });
}

export async function getArtists({ db, user }: Request): Promise<XmlHash> {
  const rows = await drizzle(db)
    .select({ id: artists.id, name: artists.name, albumCount: count(albums.id) })
    .from(artists)
    .leftJoin(albums, eq(albums.artistId, artists.id))
    .where(eq(artists.userId, user.id))
    .groupBy(artists.id)
    .orderBy(asc(artists.name));
  const entry = (artist: (typeof rows)[number]) => ({
    id: String(artist.id),
    name: artist.name,
    albumCount: artist.albumCount,
  });
  return ok({ artists: { index: alphabetical(rows, entry) } });
}

// Artists already in name order, grouped under their index letter in first-seen order.
function alphabetical<T extends { name: string }>(rows: T[], entry: (artist: T) => XmlHash) {
  return [...Map.groupBy(rows, (artist) => indexLetter(artist.name))].map(([name, group]) => ({
    name,
    artist: group.map(entry),
  }));
}

// Rails' name[0]&.upcase || "#": the first code point, upcased.
const indexLetter = (name: string) => ([...name][0] ?? "").toUpperCase() || "#";
