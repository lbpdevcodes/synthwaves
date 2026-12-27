import type { Context } from "hono";
import { literal } from "../db/literal";
import { railsTimestamp } from "../lib/rails-time";
import { attachedBlob } from "../storage/attachments";
import { fullAlbum } from "./albums";
import { fullArtist } from "./artists";
import type { SignedIn } from "./authentication";
import { destroyAlbums, destroyArtist } from "./cascade";
import { RailsCrash, railsParams, type ParamValue } from "./rails-params";
import { findOwned } from "./records";
import { json } from "./respond";
import { reindexTracks } from "./search-index";
import type { AlbumRow, ArtistRow } from "./serializers";

// What a merge writes in its transaction, then what its records' after_commit callbacks run once it
// commits. Rails runs those callbacks in the order it saved the records, so each list keeps that order.
interface Steps {
  writes: D1PreparedStatement[];
  afterCommit: D1PreparedStatement[];
}

interface Merger<Row> {
  table: "artists" | "albums";
  survivorKey: string;
  sourceKey: string;
  itself: string;
  steps(db: D1Database, survivor: Row, source: Row, now: string): Promise<Steps>;
  answer(c: Context<SignedIn>, survivor: Row): Promise<unknown>;
}

// ArtistMergesController#create, through ArtistMergeService.
export const mergeArtists = (c: Context<SignedIn>) =>
  merge<ArtistRow>(c, {
    table: "artists",
    survivorKey: "artist_id",
    sourceKey: "source_artist_id",
    itself: "an artist",
    steps: artistMergeSteps,
    answer: (context, artist) => fullArtist(context.env.DB, artist),
  });

// AlbumMergesController#create, through AlbumMergeService.
export const mergeAlbums = (c: Context<SignedIn>) =>
  merge<AlbumRow>(c, {
    table: "albums",
    survivorKey: "album_id",
    sourceKey: "source_album_id",
    itself: "an album",
    steps: (db, survivor, source, now) => albumMergeSteps(db, survivor, source.id, now),
    answer: fullAlbum,
  });

// MergesController#create: the survivor in the path, then the source, both found in the user's library
// (404), then the merge in one transaction, answering the survivor reloaded in the :full view.
async function merge<Row extends { id: number }>(c: Context<SignedIn>, merger: Merger<Row>): Promise<Response> {
  const params = await railsParams(c);
  const survivor = await findOwned<Row>(c, merger.table, c.req.param(merger.survivorKey) ?? "");
  const source = survivor && (await findSource<Row>(c, merger.table, params[merger.sourceKey]));
  if (!survivor || !source) return json({ error: "Not found" }, 404);
  if (survivor.id === source.id) return json({ error: `Cannot merge ${merger.itself} into itself.` }, 422);

  const steps = await merger.steps(c.env.DB, survivor, source, railsTimestamp(new Date()));
  await c.env.DB.batch([...steps.writes, ...steps.afterCommit]);
  return json(await merger.answer(c, (await findOwned<Row>(c, merger.table, survivor.id))!));
}

// records.find(params[:source_*_id]). Nil, a hash or a file is no id: 404. A list is several ids, each
// found or a 404; found, find answers an Array, whose id the merge then asks for: a 500, as for [].
async function findSource<Row>(c: Context<SignedIn>, table: string, value: ParamValue | undefined) {
  if (Array.isArray(value)) {
    const found = await Promise.all(flatten(value).map((id) => findOwned<Row>(c, table, id)));
    if (found.includes(null)) return null;
    throw new RailsCrash("undefined method 'id' for an Array");
  }
  if (value === undefined || typeof value === "object") return null;
  return findOwned<Row>(c, table, value);
}

const flatten = (values: ParamValue[]): ParamValue[] =>
  values.flatMap((value) => (Array.isArray(value) ? flatten(value) : [value]));

// AlbumMergeService: the source's tracks move to the target and its artist, a target with no cover takes
// the source's blob, and the source goes (src/rest/cascade.ts). Each moved track's after_update_commit
// indexes it, in id order.
async function albumMergeSteps(
  db: D1Database,
  target: { id: number; artist_id: number },
  sourceId: number,
  now: string,
): Promise<Steps> {
  const [moved, targetCover, sourceCover] = await Promise.all([
    trackIds(db, `"tracks"."album_id" = ${literal(sourceId)}`),
    attachedBlob(db, "Album", target.id, "cover_image"),
    attachedBlob(db, "Album", sourceId, "cover_image"),
  ]);
  return {
    writes: [
      db
        .prepare(`UPDATE "tracks" SET "album_id" = ?, "artist_id" = ?, "updated_at" = ? WHERE "tracks"."album_id" = ?`)
        .bind(target.id, target.artist_id, now, sourceId),
      ...(!targetCover && sourceCover ? attachCover(db, target.id, sourceCover.id, now) : []),
      ...destroyAlbums(db, `SELECT ${literal(sourceId)}`),
    ],
    afterCommit: indexTracks(db, moved),
  };
}

// cover_image.attach(blob): a new attachment, which touches the album it belongs to.
const attachCover = (db: D1Database, albumId: number, blobId: number, now: string) => [
  db
    .prepare(
      `INSERT INTO "active_storage_attachments" ("blob_id", "created_at", "name", "record_id", "record_type") VALUES (?, ?, 'cover_image', ?, 'Album')`,
    )
    .bind(blobId, now, albumId),
  db.prepare(`UPDATE "albums" SET "updated_at" = ? WHERE "albums"."id" = ?`).bind(now, albumId),
];

// ArtistMergeService: each source album, by id, folds into the target's album of the same title or moves
// to the target. Then the tracks still crediting the source move, its favorites follow, and it goes.
async function artistMergeSteps(db: D1Database, target: ArtistRow, source: ArtistRow, now: string): Promise<Steps> {
  const albums = await sourceAlbums(db, target.id, source.id);
  const folded = albums.filter((album) => album.twin_id !== null).map((album) => album.id);
  const [albumSteps, swept, favorites] = await Promise.all([
    Promise.all(
      albums.map((album) =>
        album.twin_id === null
          ? moveAlbum(db, album, target.id, now)
          : albumMergeSteps(db, { id: album.twin_id, artist_id: target.id }, album.id, now),
      ),
    ),
    trackIds(
      db,
      `"tracks"."artist_id" = ${literal(source.id)}${folded.length ? ` AND "tracks"."album_id" NOT IN (${folded.join(", ")})` : ""}`,
    ),
    favoriteSteps(db, target.id, source.id, now),
  ]);
  const destroy = { writes: destroyArtist(db, source.id), afterCommit: [] };
  return combine([...albumSteps, sweep(db, swept, target.id, now), favorites, destroy]);
}

// The source's albums by id, each with the target's album of the same title, if it has one.
const sourceAlbums = async (db: D1Database, targetId: number, sourceId: number) =>
  (
    await db
      .prepare(
        `SELECT "albums"."id", "albums"."user_id", (SELECT "twins"."id" FROM "albums" "twins" WHERE "twins"."artist_id" = ${literal(targetId)} AND "twins"."title" = "albums"."title" LIMIT 1) AS "twin_id" FROM "albums" WHERE "albums"."artist_id" = ${literal(sourceId)} ORDER BY "albums"."id" ASC`,
      )
      .all<{ id: number; user_id: number; twin_id: number | null }>()
  ).results;

// album.update!(artist: target). After the commit, reassign_tracks_to_artist credits every track on it to
// the target, guests included, without a timestamp, and reindex_tracks_search indexes them all.
const moveAlbum = (db: D1Database, album: { id: number; user_id: number }, targetId: number, now: string): Steps => ({
  writes: [
    db
      .prepare(`UPDATE "albums" SET "artist_id" = ?, "updated_at" = ? WHERE "albums"."id" = ?`)
      .bind(targetId, now, album.id),
  ],
  afterCommit: [
    db
      .prepare(`UPDATE "tracks" SET "artist_id" = ?, "user_id" = ? WHERE "tracks"."album_id" = ?`)
      .bind(targetId, album.user_id, album.id),
    reindexTracks(db, `"tracks"."album_id" = ${literal(album.id)}`),
  ],
});

// source.tracks after the albums: each saved with the target as its artist, so each is indexed again.
const sweep = (db: D1Database, ids: number[], targetId: number, now: string): Steps => ({
  writes: ids.length
    ? [
        db
          .prepare(`UPDATE "tracks" SET "artist_id" = ?, "updated_at" = ? WHERE "tracks"."id" IN (${ids.join(", ")})`)
          .bind(targetId, now),
      ]
    : [],
  afterCommit: indexTracks(db, ids),
});

// Each source favorite, by id, moves to the target, unless its user already favorites the target.
async function favoriteSteps(db: D1Database, targetId: number, sourceId: number, now: string): Promise<Steps> {
  const favoritesOf = (id: number) =>
    db
      .prepare(
        `SELECT "id", "user_id" FROM "favorites" WHERE "favorable_type" = 'Artist' AND "favorable_id" = ? ORDER BY "id"`,
      )
      .bind(id)
      .all<{ id: number; user_id: number }>();
  const [moving, kept] = await Promise.all([favoritesOf(sourceId), favoritesOf(targetId)]);
  const favorers = new Set(kept.results.map((favorite) => favorite.user_id));
  const writes = moving.results.map((favorite) => {
    if (favorers.has(favorite.user_id)) return db.prepare(`DELETE FROM "favorites" WHERE "id" = ?`).bind(favorite.id);
    favorers.add(favorite.user_id);
    return db
      .prepare(`UPDATE "favorites" SET "favorable_id" = ?, "updated_at" = ? WHERE "id" = ?`)
      .bind(targetId, now, favorite.id);
  });
  return { writes, afterCommit: [] };
}

const trackIds = async (db: D1Database, where: string) =>
  (
    await db.prepare(`SELECT "tracks"."id" FROM "tracks" WHERE ${where} ORDER BY "tracks"."id"`).all<{ id: number }>()
  ).results.map((row) => row.id);

// Track#update_search_index for each track, in id order.
const indexTracks = (db: D1Database, ids: number[]) =>
  ids.length ? [reindexTracks(db, `"tracks"."id" IN (${ids.join(", ")})`)] : [];

const combine = (steps: Steps[]): Steps => ({
  writes: steps.flatMap((step) => step.writes),
  afterCommit: steps.flatMap((step) => step.afterCommit),
});
