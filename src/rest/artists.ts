import type { Context } from "hono";
import { literal } from "../db/literal";
import type { SignedIn } from "./authentication";
import { countsBy } from "./counts";
import { listPage, type Listing } from "./listing";
import { coverUrls, findOwned } from "./records";
import { allParams, type Params } from "./request-params";
import { json } from "./respond";
import { albumSummary, artistFull, type AlbumRow, type ArtistRow } from "./serializers";

export const ARTIST_COLUMNS = [
  "id",
  "name",
  "image_url",
  "created_at",
  "updated_at",
  "category",
  "user_id",
  "apple_music_storefront",
  "musicbrainz_artist_id",
] as const;

// ArtistsController#index: Rails' statements, with literal values.
export async function listArtists(c: Context<SignedIn>): Promise<Response> {
  const params = await allParams(c);
  const { rows: artists, pagination } = await listPage<ArtistRow>(c, params, artistListing(c.get("user").id, params));
  return json({ artists: await fullArtists(c.env.DB, artists), pagination });
}

// The user's artists, filtered by q (a name fragment) and category.
export function artistListing(userId: number, params: Params): Listing {
  const where = [`"artists"."user_id" = ${literal(userId)}`];
  const q = params.get("q");
  if (q?.trim()) where.push(`(artists.name LIKE ${literal(`%${q}%`)})`);
  const category = params.get("category");
  if (category?.trim()) where.push(`"artists"."category" = ${literal(category)}`);
  return { table: "artists", columns: ARTIST_COLUMNS, where };
}

// ArtistsController#show: the artist, then its albums by year (newest first) and title.
export async function showArtist(c: Context<SignedIn>): Promise<Response> {
  const artist = await findOwned<ArtistRow>(c, "artists");
  if (!artist) return json({ error: "Not found" }, 404);

  const { results: albums } = await c.env.DB.prepare(
    `SELECT "albums".* FROM "albums" WHERE "albums"."artist_id" = ${literal(artist.id)} ORDER BY "albums"."year" DESC, "albums"."title" ASC`,
  ).all<AlbumRow>();
  return json({ ...(await fullArtist(c.env.DB, artist)), albums: await albumSummaries(c, albums) });
}

export const fullArtist = async (db: D1Database, artist: ArtistRow) => (await fullArtists(db, [artist]))[0]!;

export async function fullArtists(db: D1Database, artists: ArtistRow[]) {
  const ids = artists.map((artist) => artist.id);
  const [albums, tracks] = await Promise.all([
    countsBy(db, "albums", "artist_id", ids),
    countsBy(db, "tracks", "artist_id", ids),
  ]);
  return artists.map((artist) => artistFull(artist, { albums: albums(artist.id), tracks: tracks(artist.id) }));
}

export async function albumSummaries(c: Context<SignedIn>, albums: AlbumRow[]) {
  const ids = albums.map((album) => album.id);
  const [tracks, covers] = await Promise.all([countsBy(c.env.DB, "tracks", "album_id", ids), coverUrls(c, ids)]);
  return albums.map((album) => albumSummary(album, tracks(album.id), covers.get(album.id) ?? null));
}
