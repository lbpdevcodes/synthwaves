import type { Context } from "hono";
import { literal } from "../db/literal";
import type { SignedIn } from "./authentication";
import { json } from "./respond";

// TrackMetadataController#show: the Songs list's filter choices. Track.genre_names queries Tag, so it
// lists every user's track genres; the languages and decades are the user's music tracks'.
export async function showTrackMetadata(c: Context<SignedIn>): Promise<Response> {
  const db = c.env.DB;
  const music = `FROM "tracks" INNER JOIN "artists" ON "artists"."id" = "tracks"."artist_id" WHERE "tracks"."user_id" = ${literal(c.get("user").id)} AND "artists"."category" = 'music'`;
  const [genres, languages, decades] = await Promise.all([
    db
      .prepare(
        `SELECT DISTINCT "tags"."name" AS value FROM "tags" INNER JOIN "taggings" ON "taggings"."tag_id" = "tags"."id" WHERE "tags"."tag_type" = 'genre' AND "taggings"."taggable_type" = 'Track' ORDER BY "tags"."name" ASC`,
      )
      .all<{ value: string }>(),
    // Ruby sorts the plucked strings bytewise, as SQLite's BINARY collation does.
    db
      .prepare(
        `SELECT DISTINCT "tracks"."language" AS value ${music} AND NOT (("tracks"."language" = '' OR "tracks"."language" IS NULL)) ORDER BY value`,
      )
      .all<{ value: string }>(),
    db
      .prepare(`SELECT DISTINCT (release_year / 10) * 10 AS value ${music} AND "tracks"."release_year" IS NOT NULL`)
      .all<{ value: number }>(),
  ]);
  const values = <T>({ results }: { results: { value: T }[] }) => results.map((row) => row.value);
  return json({
    genres: values(genres),
    languages: values(languages),
    decades: values(decades).sort((a, b) => b - a),
  });
}
