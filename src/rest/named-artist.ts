import type { Context } from "hono";
import { literal } from "../db/literal";
import { downcase } from "../lib/ruby";
import { castText } from "./active-model";
import type { SignedIn } from "./authentication";
import { paramToS, type Scalar } from "./rails-params";

export type FoundArtist = { id: number; user_id: number };
// An artist a save makes in its transaction, which later statements name by subselect.
export type NewArtist = { name: string };

// Artist.find_or_create_named!: the user's artist whose LOWER(name) is the name downcased, the lowest id
// first, or the one create! would make. SQLite's LOWER folds only ASCII, so the name of an artist the
// user has, with a capital beyond ASCII ("Blue Öyster Cult"), finds nothing, and create! raises
// RecordInvalid on the taken name: "taken".
export async function namedArtist(c: Context<SignedIn>, value: Scalar): Promise<FoundArtist | NewArtist | "taken"> {
  const db = c.env.DB;
  const user = literal(c.get("user").id);
  const found = await db
    .prepare(
      `SELECT "artists"."id", "artists"."user_id" FROM "artists" WHERE "artists"."user_id" = ${user} AND (LOWER(name) = ${literal(downcase(paramToS(value)))}) ORDER BY "artists"."id" ASC LIMIT 1`,
    )
    .first<FoundArtist>();
  if (found) return found;
  const name = castText(value)!;
  const taken = await db
    .prepare(
      `SELECT 1 AS one FROM "artists" WHERE "artists"."name" = ${literal(name)} AND "artists"."user_id" = ${user} LIMIT 1`,
    )
    .first();
  return taken ? "taken" : { name };
}

export const isNew = (artist: FoundArtist | NewArtist | null): artist is NewArtist =>
  artist !== null && "name" in artist;

// The INSERT for an artist the save makes, if it makes one.
export const makeArtist = (c: Context<SignedIn>, artist: FoundArtist | NewArtist | null, now: string) =>
  isNew(artist)
    ? [
        c.env.DB.prepare(
          `INSERT INTO "artists" ("name", "created_at", "updated_at", "category", "user_id") VALUES (?, ?, ?, 'music', ?)`,
        ).bind(artist.name, now, now, c.get("user").id),
      ]
    : [];

// The artist's id as SQL: a literal, or a subselect for one the same batch makes.
export const artistIdSql = (c: Context<SignedIn>, artist: FoundArtist | NewArtist | null) =>
  isNew(artist)
    ? `(SELECT "id" FROM "artists" WHERE "user_id" = ${literal(c.get("user").id)} AND "name" = ${literal(artist.name)})`
    : literal(artist ? artist.id : null);
