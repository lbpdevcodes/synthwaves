import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { albums, artists, tracks } from "../db/schema";
import { literal } from "../db/literal";
import { toI } from "../lib/ruby";
import { albumListIds, type ListShape } from "./album-list";
import { ok } from "./envelope";
import { albumEntries, starredTracks, trackEntry } from "./entries";
import type { Request } from "./methods";
import { audioFile, audioFileOf } from "./playable";
import type { SubsonicParams } from "./params";
import type { XmlHash } from "./xml";

const ordered = (orderBy: string, byArtist = false): ListShape => ({ byArtist, filter: "", orderBy });

const BY_TITLE = ordered(`ORDER BY "albums"."title" ASC`);

// Rails' case on type || "alphabeticalByName"; any other type orders by title.
const SHAPES = new Map<string, (params: SubsonicParams) => ListShape>([
  ["newest", () => ordered(`ORDER BY "albums"."created_at" DESC`)],
  ["random", () => ordered("ORDER BY RANDOM()")],
  ["alphabeticalByName", () => BY_TITLE],
  ["alphabeticalByArtist", () => ordered("ORDER BY artists.name", true)],
  [
    "byYear",
    (params) => ({
      byArtist: false,
      filter: `AND "albums"."year" BETWEEN ${literal(toI(params.get("fromYear")))} AND ${literal(toI(params.get("toYear")))}`,
      orderBy: `ORDER BY "albums"."year" ASC`,
    }),
  ],
  ["byGenre", (params) => byGenre(params.get("genre"))],
]);

// where(genre: params[:genre]) with no ORDER BY; a missing genre is where(genre: nil), IS NULL.
function byGenre(genre: string | undefined): ListShape {
  const filter = genre === undefined ? `AND "albums"."genre" IS NULL` : `AND "albums"."genre" = ${literal(genre)}`;
  return { byArtist: false, filter, orderBy: "" };
}

export async function getAlbumList2({ db, user, params }: Request): Promise<XmlHash> {
  const shape = SHAPES.get(params.get("type") ?? "alphabeticalByName")?.(params) ?? BY_TITLE;
  const ids = await albumListIds(db, shape, {
    userId: user.id,
    size: sizeOf(params),
    offset: toI(params.get("offset") ?? "0"),
    includeEmpty: params.get("includeEmpty") === "true",
  });
  return ok({ albumList2: { album: await albumEntries(db, ids) } });
}

export async function getRandomSongs({ db, user, params }: Request): Promise<XmlHash> {
  const rows = await drizzle(db)
    .select({ track: tracks, album: albums, artist: artists })
    .from(tracks)
    .innerJoin(audioFile, audioFileOf(tracks.id))
    .innerJoin(albums, eq(albums.id, tracks.albumId))
    .innerJoin(artists, eq(artists.id, tracks.artistId))
    .where(eq(tracks.userId, user.id))
    .orderBy(sql`RANDOM()`)
    .limit(sizeOf(params));
  const starred = await starredTracks(db, user.id);
  return ok({ randomSongs: { song: rows.map((row) => trackEntry(row, starred)) } });
}

// (params[:size] || 10).to_i.clamp(1, 500)
const sizeOf = (params: SubsonicParams) => Math.min(Math.max(toI(params.get("size") ?? "10"), 1), 500);
