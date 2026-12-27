import type { Context } from "hono";
import { idLiterals } from "../db/id-list";
import { literal } from "../db/literal";
import { integerForWhere } from "../lib/ruby";
import { railsTimestamp } from "../lib/rails-time";
import type { SignedIn } from "./authentication";
import { pageOf } from "./listing";
import { Page } from "./pagination";
import { findOwned } from "./records";
import { allParams } from "./request-params";
import { json } from "./respond";
import { favoriteView, type Favorable, type FavoriteRow } from "./serializers";

const ALLOWED_TYPES = ["Track", "Album", "Artist"];

// FavoritesController#index: the user's favorites, newest first. A type other than the three filters
// nothing.
export async function listFavorites(c: Context<SignedIn>): Promise<Response> {
  const params = await allParams(c);
  const where = [`"favorites"."user_id" = ${literal(c.get("user").id)}`];
  const type = params.get("type");
  if (type?.trim() && ALLOWED_TYPES.includes(type)) where.push(`"favorites"."favorable_type" = ${literal(type)}`);

  const { rows, pagination } = await pageOf<FavoriteRow>(c.env.DB, new Page(params), {
    table: "favorites",
    where,
    order: `ORDER BY "favorites"."created_at" DESC`,
  });
  const favorableOf = await favorables(c.env.DB, rows);
  return json({ favorites: rows.map((row) => favoriteView(row, favorableOf(row))), pagination });
}

const TABLES: Record<string, string> = { Track: "tracks", Album: "albums", Artist: "artists" };

// FavoritesController#create: the user's track, album or artist, favorited once. An existing favorite
// answers 200 as it is.
export async function createFavorite(c: Context<SignedIn>): Promise<Response> {
  const db = c.env.DB;
  const params = await allParams(c);
  const type = params.get("favorable_type");
  if (type === undefined || !ALLOWED_TYPES.includes(type))
    return json({ error: `favorable_type must be one of: ${ALLOWED_TYPES.join(", ")}` }, 422);
  const favorable = await findOwned<{ id: number }>(c, TABLES[type]!, params.get("favorable_id"));
  if (!favorable) return json({ error: "Not found" }, 404);

  const user = c.get("user").id;
  const existing = await db
    .prepare(
      `SELECT "favorites".* FROM "favorites" WHERE "favorites"."user_id" = ${literal(user)} AND "favorites"."favorable_type" = ${literal(type)} AND "favorites"."favorable_id" = ${literal(favorable.id)} LIMIT 1`,
    )
    .first<FavoriteRow>();
  const now = railsTimestamp(new Date());
  const favorite =
    existing ??
    (await db
      .prepare(
        `INSERT INTO "favorites" ("user_id", "favorable_type", "favorable_id", "created_at", "updated_at") VALUES (?, ?, ?, ?, ?) RETURNING *`,
      )
      .bind(user, type, favorable.id, now, now)
      .first<FavoriteRow>())!;
  const favorableOf = await favorables(db, [favorite]);
  return json(favoriteView(favorite, favorableOf(favorite)), existing ? 200 : 201);
}

// FavoritesController#destroy: by id, unless the id is "0" or a favorable_type is given; then by
// favorable_type and favorable_id.
export async function destroyFavorite(c: Context<SignedIn>): Promise<Response> {
  const db = c.env.DB;
  const id = c.req.param("id") ?? "";
  const params = await allParams(c);
  const type = params.get("favorable_type");
  const favorite =
    id !== "0" && id.trim() && !type?.trim()
      ? await findOwned<FavoriteRow>(c, "favorites")
      : await db
          .prepare(
            `SELECT "favorites".* FROM "favorites" WHERE "favorites"."user_id" = ${literal(c.get("user").id)} AND "favorites"."favorable_type" ${type === undefined ? "IS NULL" : `= ${literal(type)}`} AND "favorites"."favorable_id" ${equalsId(params.get("favorable_id"))} LIMIT 1`,
          )
          .first<FavoriteRow>();
  if (!favorite) return json({ error: "Not found" }, 404);

  await db.prepare(`DELETE FROM "favorites" WHERE "favorites"."id" = ?`).bind(favorite.id).run();
  return new Response(null, { status: 204 });
}

// where(favorable_id: param): IS NULL when there is none, else the param cast as Active Model casts it.
const equalsId = (param: string | undefined) =>
  param === undefined ? "IS NULL" : `= ${literal(integerForWhere(param))}`;

type Titled = { id: number; title: string; artist_id: number };

// includes(:favorable): the tracks, albums and artists the page's favorites are of, by id, and the
// artist of each track and album.
export async function favorables(db: D1Database, favorites: FavoriteRow[]) {
  const idsOf = (type: string) =>
    idLiterals([...new Set(favorites.filter((f) => f.favorable_type === type).map((f) => f.favorable_id))]);
  const titled = (table: "tracks" | "albums") =>
    db
      .prepare(
        `SELECT "${table}"."id", "${table}"."title", "${table}"."artist_id" FROM "${table}" WHERE "${table}"."id" IN (${idsOf(table === "tracks" ? "Track" : "Album")})`,
      )
      .all<Titled>()
      .then(({ results }) => new Map(results.map((row) => [row.id, row])));
  const [trackOf, albumOf] = await Promise.all([titled("tracks"), titled("albums")]);
  const artistIds = [
    ...favorites.filter((f) => f.favorable_type === "Artist").map((f) => f.favorable_id),
    ...[...trackOf.values(), ...albumOf.values()].map((row) => row.artist_id),
  ];
  const { results: artists } = await db
    .prepare(
      `SELECT "artists"."id", "artists"."name" FROM "artists" WHERE "artists"."id" IN (${idLiterals([...new Set(artistIds)])})`,
    )
    .all<{ id: number; name: string }>();
  const artistOf = new Map(artists.map((artist) => [artist.id, artist]));

  const withArtist = (row: Titled | undefined): Favorable | null =>
    row ? { id: row.id, title: row.title, artist: { name: artistOf.get(row.artist_id)!.name } } : null;
  return (favorite: FavoriteRow): Favorable | null => {
    if (favorite.favorable_type === "Track") return withArtist(trackOf.get(favorite.favorable_id));
    if (favorite.favorable_type === "Album") return withArtist(albumOf.get(favorite.favorable_id));
    if (favorite.favorable_type !== "Artist") return null;
    const artist = artistOf.get(favorite.favorable_id);
    return artist ? { id: artist.id, name: artist.name } : null;
  };
}
