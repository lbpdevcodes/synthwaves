import type { Context } from "hono";
import { literal } from "../db/literal";
import { railsTimestamp } from "../lib/rails-time";
import { blank } from "../lib/ruby";
import { castText } from "./active-model";
import { fullArtist, ARTIST_COLUMNS } from "./artists";
import type { SignedIn } from "./authentication";
import { destroyArtist as destroyStatements } from "./cascade";
import { RailsCrash, permitScalars, railsParams, requireHash, type ParamHash, type Scalar } from "./rails-params";
import { findOwned } from "./records";
import { json } from "./respond";
import { reindexTracks } from "./search-index";
import type { ArtistRow } from "./serializers";

const WRAPPING = { key: "artist", attributes: ARTIST_COLUMNS };
const CATEGORIES = ["music", "podcast"];

// ArtistsController#create: current_user.artists.build(artist_params), saved.
export async function createArtist(c: Context<SignedIn>): Promise<Response> {
  const attributes = artistParams(await railsParams(c, WRAPPING));
  const name = attributes.name === undefined ? null : castText(attributes.name);
  const category = attributes.category === undefined ? "music" : categoryFrom(attributes.category);
  const errors = await validate(c, name, null);
  if (errors.length) return json({ errors }, 422);

  const now = railsTimestamp(new Date());
  const artist = await c.env.DB.prepare(
    `INSERT INTO "artists" ("name", "created_at", "updated_at", "category", "user_id") VALUES (?, ?, ?, ?, ?) RETURNING *`,
  )
    .bind(name, now, now, notNull(category), c.get("user").id)
    .first<ArtistRow>();
  return json(await fullArtist(c.env.DB, artist!), 201);
}

// ArtistsController#update: the artist found (404) before its params are read, then saved when
// something changed. A new name adds each of the artist's tracks to tracks_search again.
export async function updateArtist(c: Context<SignedIn>): Promise<Response> {
  const params = await railsParams(c, WRAPPING);
  const artist = await findOwned<ArtistRow>(c, "artists");
  if (!artist) return json({ error: "Not found" }, 404);
  const attributes = artistParams(params);
  const name = attributes.name === undefined ? artist.name : castText(attributes.name);
  const category = attributes.category === undefined ? artist.category : categoryFrom(attributes.category);
  const errors = await validate(c, name, artist.id);
  if (errors.length) return json({ errors }, 422);
  if (name === artist.name && category === artist.category) return json(await fullArtist(c.env.DB, artist));

  const db = c.env.DB;
  const [updated] = await db.batch([
    db
      .prepare(`UPDATE "artists" SET "name" = ?, "category" = ?, "updated_at" = ? WHERE "artists"."id" = ? RETURNING *`)
      .bind(name, notNull(category), railsTimestamp(new Date()), artist.id),
    ...(name === artist.name ? [] : [reindexTracks(db, `"tracks"."artist_id" = ${literal(artist.id)}`)]),
  ]);
  return json(await fullArtist(db, (updated!.results as ArtistRow[])[0]!));
}

// ArtistsController#destroy: the artist and what hangs off it (src/rest/cascade.ts), in one batch.
export async function destroyArtist(c: Context<SignedIn>): Promise<Response> {
  await railsParams(c);
  const artist = await findOwned<ArtistRow>(c, "artists");
  if (!artist) return json({ error: "Not found" }, 404);
  await c.env.DB.batch(destroyStatements(c.env.DB, artist.id));
  return new Response(null, { status: 204 });
}

const artistParams = (params: ParamHash) => permitScalars(requireHash(params, "artist"), ["name", "category"]);

// The enum's cast: music or podcast; a blank value is nil, which the NOT NULL column refuses only once
// the validations pass; anything else raises ArgumentError as it is assigned.
function categoryFrom(value: Scalar): string | null {
  if (typeof value === "string" && CATEGORIES.includes(value)) return value;
  if (value === null || value === false || (typeof value === "string" && blank(value))) return null;
  throw new RailsCrash(`'${String(value)}' is not a valid category`);
}

function notNull(category: string | null): string {
  if (category === null) throw new RailsCrash("NOT NULL constraint failed: artists.category");
  return category;
}

// validates :name, presence: true, uniqueness: {scope: :user_id}, the comparison by byte.
async function validate(c: Context<SignedIn>, name: string | null, self: number | null): Promise<string[]> {
  if (name === null || blank(name)) return ["Name can't be blank"];
  const other = self === null ? "" : ` AND "artists"."id" != ${literal(self)}`;
  const taken = await c.env.DB.prepare(
    `SELECT 1 AS one FROM "artists" WHERE "artists"."name" = ${literal(name)} AND "artists"."user_id" = ${literal(c.get("user").id)}${other} LIMIT 1`,
  ).first();
  return taken ? ["Name has already been taken"] : [];
}
