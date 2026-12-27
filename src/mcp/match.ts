import { literal } from "../db/literal";
import { downcase } from "../lib/ruby";

interface Candidate {
  id: number;
  title: string;
  artist: string;
}

// TrackMatcherService: "Artist - Title" or a bare title, matched in the user's library. An exact
// title (any case) first, the artist too when given; then a title containing it, preferring the artist.
export async function matchTrack(db: D1Database, userId: number, query: string) {
  const [artistHint, titleHint] = splitQuery(query.trim());
  const candidates = (where: string) =>
    db
      .prepare(
        `SELECT "tracks"."id", "tracks"."title", "artists"."name" AS "artist" FROM "tracks" INNER JOIN "artists" ON "artists"."id" = "tracks"."artist_id"
         WHERE "tracks"."user_id" = ${literal(userId)} AND ${where} ORDER BY "tracks"."id" ASC`,
      )
      .all<Candidate>()
      .then((result) => result.results);
  const sameArtist = (track: Candidate) => artistHint !== null && downcase(track.artist) === downcase(artistHint);

  const exact = await candidates(`LOWER("tracks"."title") = ${literal(downcase(titleHint))}`);
  const exactMatch = artistHint === null ? exact[0] : exact.find(sameArtist);
  if (exactMatch) return { track: exactMatch, confidence: "exact" };

  const pattern = `%${titleHint.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
  const partial = await candidates(`"tracks"."title" LIKE ${literal(pattern)} ESCAPE '\\'`);
  const partialMatch =
    artistHint === null
      ? partial[0]
      : (partial.find((track) => downcase(track.artist).includes(downcase(artistHint))) ?? partial[0]);
  if (partialMatch) return { track: partialMatch, confidence: "partial" };
  return { track: null, confidence: null };
}

function splitQuery(query: string): [string | null, string] {
  if (query.includes(" - ")) {
    const at = query.indexOf(" - ");
    const [artist, title] = [query.slice(0, at).trim(), query.slice(at + 3).trim()];
    if (artist !== "" && title !== "") return [artist, title];
  }
  return [null, query];
}
