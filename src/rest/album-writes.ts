import type { Context } from "hono";
import { literal } from "../db/literal";
import { railsTimestamp } from "../lib/rails-time";
import { blank, strip } from "../lib/ruby";
import { castInteger, castText } from "./active-model";
import { ALBUM_COLUMNS, fullAlbum } from "./albums";
import type { SignedIn } from "./authentication";
import { destroyAlbums } from "./cascade";
import {
  RailsCrash,
  paramToS,
  permitScalars,
  railsParams,
  requireHash,
  type ParamHash,
  type Scalar,
} from "./rails-params";
import { findOwned } from "./records";
import { artistIdSql, makeArtist, namedArtist, type FoundArtist, type NewArtist } from "./named-artist";
import { json } from "./respond";
import { reindexTracks } from "./search-index";
import type { AlbumRow } from "./serializers";

const WRAPPING = { key: "album", attributes: ALBUM_COLUMNS };
const PERMITTED = ["title", "artist_id", "artist_name", "year", "genre"];

type Draft = { title: string | null; artist_id: number | null; year: number | null; genre: string | null };
type Attributes = Record<string, Scalar>;
// The artist an album goes under: one that exists (anyone's, which validation then refuses), one
// AlbumSave makes in the save's transaction, or none.
type Artist = FoundArtist | NewArtist | null;

const NO_ALBUM: Draft = { title: null, artist_id: null, year: null, genre: null };

// AlbumsController#create, through AlbumSave.
export async function createAlbum(c: Context<SignedIn>): Promise<Response> {
  const attributes = albumParams(await railsParams(c, WRAPPING));
  const draft = assign(NO_ALBUM, attributes);
  const artist = await artistFor(c, draft, attributes);
  const errors = await validate(c, draft, artist, { self: null, linksChanging: true });
  if (errors.length) return json({ errors }, 422);

  const db = c.env.DB;
  const now = railsTimestamp(new Date());
  const made = await db.batch([
    ...makeArtist(c, artist, now),
    db
      .prepare(
        `INSERT INTO "albums" ("title", "artist_id", "year", "genre", "created_at", "updated_at", "user_id") VALUES (?, ${artistIdSql(c, artist)}, ?, ?, ?, ?, ?) RETURNING *`,
      )
      .bind(draft.title, draft.year, draft.genre, now, now, c.get("user").id),
  ]);
  return json(await fullAlbum(c, (made.at(-1)!.results as AlbumRow[])[0]!), 201);
}

// AlbumsController#update, through AlbumSave: the album found (404) before its params are read, then
// saved when something changed. After the save, in the order Album declares them:
// - a new artist takes every track on the album (update_all, so their updated_at stays);
// - a new title or artist adds each track to tracks_search again.
export async function updateAlbum(c: Context<SignedIn>): Promise<Response> {
  const params = await railsParams(c, WRAPPING);
  const album = await findOwned<AlbumRow>(c, "albums");
  if (!album) return json({ error: "Not found" }, 404);
  const attributes = albumParams(params);
  const draft = assign(album, attributes);
  const artist = await artistFor(c, draft, attributes);
  const moved = artist === null || !("id" in artist) || artist.id !== album.artist_id;
  const errors = await validate(c, draft, artist, { self: album.id, linksChanging: moved });
  if (errors.length) return json({ errors }, 422);
  const retitled = draft.title !== album.title;
  if (!moved && !retitled && draft.year === album.year && draft.genre === album.genre)
    return json(await fullAlbum(c, album));

  const db = c.env.DB;
  const now = railsTimestamp(new Date());
  const inAlbum = `"tracks"."album_id" = ${literal(album.id)}`;
  const ofAlbum = (column: string) => `(SELECT "${column}" FROM "albums" WHERE "id" = ${literal(album.id)})`;
  const artistMade = makeArtist(c, artist, now);
  const saved = await db.batch([
    ...artistMade,
    db
      .prepare(
        `UPDATE "albums" SET "title" = ?, "artist_id" = ${artistIdSql(c, artist)}, "year" = ?, "genre" = ?, "updated_at" = ? WHERE "albums"."id" = ? RETURNING *`,
      )
      .bind(draft.title, draft.year, draft.genre, now, album.id),
    ...(moved
      ? [
          db.prepare(
            `UPDATE "tracks" SET "artist_id" = ${ofAlbum("artist_id")}, "user_id" = ${ofAlbum("user_id")} WHERE ${inAlbum}`,
          ),
        ]
      : []),
    ...(moved || retitled ? [reindexTracks(db, inAlbum)] : []),
  ]);
  return json(await fullAlbum(c, (saved[artistMade.length]!.results as AlbumRow[])[0]!));
}

// AlbumsController#destroy: the album, its tracks and what hangs off them (src/rest/cascade.ts).
export async function destroyAlbum(c: Context<SignedIn>): Promise<Response> {
  await railsParams(c);
  const album = await findOwned<AlbumRow>(c, "albums");
  if (!album) return json({ error: "Not found" }, 404);
  await c.env.DB.batch(destroyAlbums(c.env.DB, `SELECT ${literal(album.id)}`));
  return new Response(null, { status: 204 });
}

const albumParams = (params: ParamHash): Attributes => permitScalars(requireHash(params, "album"), PERMITTED);

const assign = (current: Draft, attributes: Attributes): Draft => ({
  title: attributes.title === undefined ? current.title : castText(attributes.title),
  artist_id: attributes.artist_id === undefined ? current.artist_id : castInteger(attributes.artist_id),
  year: attributes.year === undefined ? current.year : castInteger(attributes.year),
  genre: attributes.genre === undefined ? current.genre : castText(attributes.genre),
});

// A present artist_name (to_s, stripped) wins over artist_id. A name find_or_create_named! can't make
// raises RecordInvalid, which AlbumSave doesn't rescue: Rails' 422 page.
async function artistFor(c: Context<SignedIn>, draft: Draft, attributes: Attributes): Promise<Artist> {
  const name = strip(paramToS(attributes.artist_name));
  if (!blank(name)) {
    const named = await namedArtist(c, name);
    if (named === "taken") throw new RailsCrash("Validation failed: Name has already been taken", 422);
    return named;
  }
  if (draft.artist_id === null) return null;
  return c.env.DB.prepare(`SELECT "artists"."id", "artists"."user_id" FROM "artists" WHERE "artists"."id" = ? LIMIT 1`)
    .bind(draft.artist_id)
    .first<FoundArtist>();
}

// Album's validations, in the order it declares them. The library check runs only when the artist
// changes (on create, the user does).
async function validate(
  c: Context<SignedIn>,
  draft: Draft,
  artist: Artist,
  { self, linksChanging }: { self: number | null; linksChanging: boolean },
) {
  const errors = [];
  if (artist === null) errors.push("Artist must exist");
  if (draft.title === null || blank(draft.title)) errors.push("Title can't be blank");
  else if (artist && "id" in artist && (await titleTaken(c.env.DB, draft.title, artist.id, self)))
    errors.push("Title has already been taken");
  if (artist && "id" in artist && linksChanging && artist.user_id !== c.get("user").id)
    errors.push("Artist must be in the same library");
  return errors;
}

const titleTaken = async (db: D1Database, title: string, artistId: number, self: number | null) =>
  (await db
    .prepare(
      `SELECT 1 AS one FROM "albums" WHERE "albums"."title" = ? AND "albums"."artist_id" = ?${self === null ? "" : ` AND "albums"."id" != ${literal(self)}`} LIMIT 1`,
    )
    .bind(title, artistId)
    .first()) !== null;
