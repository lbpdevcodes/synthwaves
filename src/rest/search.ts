import type { Context } from "hono";
import { idLiterals } from "../db/id-list";
import { literal } from "../db/literal";
import { downcase, splitStripped, toI } from "../lib/ruby";
import type { SignedIn } from "./authentication";
import { allParams, type Params } from "./request-params";
import { json } from "./respond";
import {
  albumSearchResult,
  artistSummary,
  trackEmbedded,
  type AlbumRow,
  type ArtistRow,
  type TrackRow,
} from "./serializers";
import { trackRefs } from "./tracks";

const TYPES = ["artist", "album", "track"];

// SearchController#index through SearchService. No statement orders its rows, so each is Rails' own,
// joins included: SQLite's plan decides which rows a LIMIT keeps.
export async function search(c: Context<SignedIn>): Promise<Response> {
  const params = await allParams(c);
  if (!params.get("q")?.trim()) return json({ error: "q parameter required" }, 422);
  return json(await searchResults(c, params));
}

// SearchService: the user's artists, albums and tracks matching q, each type capped at limit.
export async function searchResults(c: Context<SignedIn>, params: Params) {
  const q = params.get("q") ?? "";
  const options = searchOptions(params);
  const db = c.env.DB;
  const user = literal(c.get("user").id);
  const like = (column: string) => `(${column} LIKE ${literal(`%${q}%`)})`;
  const favoritesOf = (type: string, column: string) =>
    `${column} IN (SELECT "favorites"."favorable_id" FROM "favorites" WHERE "favorites"."user_id" = ${user} AND "favorites"."favorable_type" = '${type}')`;
  const select = async <Row>(wanted: string, table: string, joins: string[], where: (string | false)[]) => {
    if (!options.types.includes(wanted)) return [];
    const conditions = [`"${table}"."user_id" = ${user}`, ...where.filter((condition) => condition !== false)];
    const { results } = await db
      .prepare(
        `SELECT "${table}".* FROM "${table}" ${joins.map((join) => `${join} `).join("")}WHERE ${conditions.join(" AND ")} LIMIT ${options.limit}`,
      )
      .all<Row>();
    return results;
  };
  const { category, genre, yearFrom, yearTo, favoritesOnly, tags } = options;
  const inCategory = category !== null && `"artists"."category" = ${literal(category)}`;
  const byAlbum = genre !== null || yearFrom !== null || yearTo !== null;

  const [artists, albums, tracks] = await Promise.all([
    select<ArtistRow>(
      "artist",
      "artists",
      [],
      [like("name"), inCategory, favoritesOnly && favoritesOf("Artist", `"artists"."id"`)],
    ),
    select<AlbumRow>("album", "albums", category === null ? [] : [JOIN.albumArtist], [
      like("albums.title"),
      inCategory,
      genre !== null && `"albums"."genre" = ${literal(genre)}`,
      yearFrom !== null && `(year >= ${yearFrom})`,
      yearTo !== null && `(year <= ${yearTo})`,
      favoritesOnly && favoritesOf("Album", `"albums"."id"`),
    ]),
    select<TrackRow>("track", "tracks", trackJoins(category !== null, byAlbum), [
      like("tracks.title"),
      inCategory,
      genre !== null && `"albums"."genre" = ${literal(genre)}`,
      yearFrom !== null && `(albums.year >= ${yearFrom})`,
      yearTo !== null && `(albums.year <= ${yearTo})`,
      favoritesOnly && favoritesOf("Track", `"tracks"."id"`),
      tags.length > 0 && taggedWith(tags),
    ]),
  ]);

  const [artistOf, refsOf] = await Promise.all([albumArtists(db, albums), trackRefs(db, tracks)]);
  return {
    artists: artists.map(artistSummary),
    albums: albums.map((album) => albumSearchResult(album, artistOf.get(album.artist_id)!)),
    tracks: tracks.map((track) => trackEmbedded(track, refsOf(track))),
  };
}

// The controller's reading of the params, as it hands them to SearchService. category is presence, so
// an absent one is nil over the service's "music" default; a year is to_i whenever the param exists.
function searchOptions(params: Params) {
  const types = params.get("types");
  const year = (name: string) => {
    const value = params.get(name);
    return value === undefined ? null : toI(value);
  };
  const tags = params.get("tags");
  return {
    types: types?.trim() ? splitStripped(types, ",") : TYPES,
    limit: Math.min(toI(params.get("limit") ?? "20"), 50),
    genre: params.get("genre")?.trim() ? params.get("genre")! : null,
    yearFrom: year("year_from"),
    yearTo: year("year_to"),
    favoritesOnly: params.get("favorites_only") === "1",
    category: params.get("category")?.trim() ? params.get("category")! : null,
    tags: tags === undefined ? [] : splitStripped(tags, ","),
  };
}

const JOIN = {
  albumArtist: `INNER JOIN "artists" ON "artists"."id" = "albums"."artist_id"`,
  trackArtist: `INNER JOIN "artists" ON "artists"."id" = "tracks"."artist_id"`,
  trackAlbum: `INNER JOIN "albums" ON "albums"."id" = "tracks"."album_id"`,
};

// joins(:artist) for a category and joins(:album) for a genre or year, in that order. Once anything is
// joined, includes(:artist, :album) eager-loads the other with a LEFT OUTER JOIN.
function trackJoins(byCategory: boolean, byAlbum: boolean): string[] {
  const joins = [...(byCategory ? [JOIN.trackArtist] : []), ...(byAlbum ? [JOIN.trackAlbum] : [])];
  if (byCategory && !byAlbum) joins.push(`LEFT OUTER JOIN "albums" ON "albums"."id" = "tracks"."album_id"`);
  if (byAlbum && !byCategory) joins.push(`LEFT OUTER JOIN "artists" ON "artists"."id" = "tracks"."artist_id"`);
  return joins;
}

// filter_by_tags: tracks with a tagging of any of the names, downcased.
function taggedWith(tags: string[]): string {
  const names = tags.map(downcase);
  const match =
    names.length === 1 ? `= ${literal(names[0]!)}` : `IN (${names.map((name) => literal(name)).join(", ")})`;
  return `"tracks"."id" IN (SELECT "taggings"."taggable_id" FROM "taggings" INNER JOIN "tags" ON "tags"."id" = "taggings"."tag_id" WHERE "taggings"."taggable_type" = 'Track' AND "tags"."name" ${match})`;
}

async function albumArtists(db: D1Database, albums: AlbumRow[]) {
  const { results } = await db
    .prepare(
      `SELECT "artists"."id", "artists"."name" FROM "artists" WHERE "artists"."id" IN (${idLiterals([...new Set(albums.map((album) => album.artist_id))])})`,
    )
    .all<{ id: number; name: string }>();
  return new Map(results.map((artist) => [artist.id, artist]));
}
