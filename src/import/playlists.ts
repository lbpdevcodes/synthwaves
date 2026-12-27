import type { Context } from "hono";
import { literal } from "../db/literal";
import { railsTimestamp } from "../lib/rails-time";
import { downcase } from "../lib/ruby";
import { castText } from "../rest/active-model";
import type { SignedIn } from "../rest/authentication";
import { insertEntries } from "../rest/playlist-entries";
import {
  isHash,
  paramToS,
  present,
  RailsCrash,
  railsParams,
  scalarParam,
  type ParamHash,
  type ParamValue,
} from "../rest/rails-params";
import { json } from "../rest/respond";

// Lower-cased title, artist and album to the user's first track with them.
type Library = Map<string, number>;

// API::Import::PlaylistsController#create (rake playlists:push): a new playlist of the user's tracks
// found by title, artist and album, in any case, and a list of those it couldn't find. Rails saves the
// playlist, then each entry as it finds its track, so a track it can't read (not a hash) crashes the
// request with the playlist and the entries before it saved.
export async function importPlaylist(c: Context<SignedIn>): Promise<Response> {
  const params = await railsParams(c);
  const name = scalarParam(params.name);
  if (!present(name)) return json({ error: "name is required" }, 422);
  const db = c.env.DB;
  const user = c.get("user").id;
  const stored = castText(name)!;
  const taken = await db
    .prepare(`SELECT 1 AS "one" FROM "playlists" WHERE "user_id" = ? AND "name" = ? LIMIT 1`)
    .bind(user, stored)
    .first();
  if (taken) return json({ error: `Playlist '${paramToS(name)}' already exists` }, 409);

  const now = railsTimestamp(new Date());
  const id = (await db
    .prepare(
      `INSERT INTO "playlists" ("name", "user_id", "created_at", "updated_at", "playlist_tracks_count") VALUES (?, ?, ?, ?, 0) RETURNING "id"`,
    )
    .bind(stored, user, now, now)
    .first<number>("id"))!;

  const wanted = listed(params.tracks);
  const readable = wanted.findIndex((track) => !isHash(track));
  const tracks = (readable < 0 ? wanted : wanted.slice(0, readable)) as ParamHash[];
  const library = await libraryFor(db, user, tracks);
  const found: number[] = [];
  const notFound: Record<string, ParamValue>[] = [];
  for (const track of tracks) {
    const match = library.get(keyOf(track));
    if (match === undefined)
      notFound.push({ title: track.title ?? null, artist: track.artist ?? null, album: track.album ?? null });
    else found.push(match);
  }
  if (found.length) await db.batch(insertEntries(db, id, found, 1, now));
  if (readable >= 0) throw new RailsCrash("undefined method '[]' for a track that isn't a hash");

  return json(
    { id, name: stored, tracks_matched: found.length, tracks_not_found: notFound.length, not_found: notFound },
    201,
  );
}

// Array(params[:tracks]): nothing is none, a list is itself, and anything else (a hash too) one track.
function listed(value: ParamValue | undefined): ParamValue[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

// What Rails compares: each param's to_s, downcased, against the column's SQLite LOWER.
const keyOf = (track: ParamHash) =>
  JSON.stringify([track.title, track.artist, track.album].map((value) => downcase(paramToS(value))));

// The user's tracks whose lower-cased title is one sent, by lower-cased title, artist and album, each
// to the lowest id (`.first` orders by id). Read in chunks, so a long playlist stays a few queries.
async function libraryFor(db: D1Database, user: number, tracks: ParamHash[]): Promise<Library> {
  const titles = [...new Set(tracks.map((track) => downcase(paramToS(track.title))))];
  const library: Library = new Map();
  for (let at = 0; at < titles.length; at += 90) {
    const chunk = titles.slice(at, at + 90);
    const rows = await db
      .prepare(
        `SELECT "tracks"."id", LOWER("tracks"."title"), LOWER("artists"."name"), LOWER("albums"."title") FROM "tracks"
         INNER JOIN "artists" ON "artists"."id" = "tracks"."artist_id" INNER JOIN "albums" ON "albums"."id" = "tracks"."album_id"
         WHERE "tracks"."user_id" = ${literal(user)} AND LOWER("tracks"."title") IN (${chunk.map(() => "?").join(", ")})
         ORDER BY "tracks"."id" ASC`,
      )
      .bind(...chunk)
      .raw<[number, string, string, string]>();
    for (const [id, ...names] of rows) {
      const key = JSON.stringify(names);
      if (!library.has(key)) library.set(key, id);
    }
  }
  return library;
}
