// playlists_controller.rb's writes: createPlaylist (which also renames and refills one), deletePlaylist
// and shufflePlaylist, a synthwaves extension. A virtual playlist can be shuffled, never changed.
import { literal } from "../db/literal";
import type { User } from "../db/schema";
import { railsTimestamp } from "../lib/rails-time";
import { blank, integerForWhere, toI } from "../lib/ruby";
import { insertEntries, shuffle } from "../rest/playlist-entries";
import { RailsCrash } from "../rest/rails-params";
import { ok, SubsonicError } from "./envelope";
import type { Request } from "./methods";
import { getPlaylist, storedEntry, type StoredPlaylist } from "./playlists";
import { playlistTotals } from "./playlist-totals";
import { arrange } from "./smart-playlist-shuffle";
import { VIRTUAL_PLAYLISTS, virtualTrackIds } from "./virtual-playlists";
import type { XmlHash } from "./xml";

// playlistId's playlist (renamed when a name is given) or a new one named name or "New Playlist"; then,
// with songId, its songs replaced by those, in order.
export async function createPlaylist({ db, user, params }: Request): Promise<XmlHash> {
  if (VIRTUAL_PLAYLISTS.has(params.get("playlistId") ?? ""))
    throw new SubsonicError(70, "Cannot modify a virtual playlist");
  const now = railsTimestamp(new Date());
  let playlist: StoredPlaylist;
  if (params.present("playlistId") !== undefined) {
    playlist = await owned(db, user, params.get("playlistId"));
    const name = params.present("name");
    if (name !== undefined && name !== playlist.name) {
      await db
        .prepare(`UPDATE "playlists" SET "name" = ?, "updated_at" = ? WHERE "playlists"."id" = ?`)
        .bind(name, now, playlist.id)
        .run();
      playlist = { ...playlist, name };
    }
  } else {
    const name = params.get("name") ?? "New Playlist";
    if (blank(name)) throw new RailsCrash("Validation failed: Name can't be blank", 422);
    playlist = (await db
      .prepare(
        `INSERT INTO "playlists" ("name", "user_id", "created_at", "updated_at", "playlist_tracks_count") VALUES (?, ?, ?, ?, 0) RETURNING "id", "name"`,
      )
      .bind(name, user.id, now, now)
      .first<StoredPlaylist>())!;
  }
  const songs = params.list("songId");
  if (songs) await replaceSongs(db, playlist.id, songs, now);
  return ok({ playlist: storedEntry(playlist, user, await playlistTotals(db, user.id)) });
}

// playlist_tracks.destroy_all, then one entry per song from position 1. Any track may go in, the user's
// or not, but each must exist: the first that doesn't fails as RecordInvalid, with the songs before it
// saved. The counter cache drops by the entries removed and rises by those made.
async function replaceSongs(db: D1Database, playlistId: number, songs: string[], now: string) {
  const ids = songs.map((song) => (blank(song) ? null : toI(song)));
  const named = ids.filter((id) => id !== null);
  const { results } = named.length
    ? await db
        .prepare(`SELECT "id" FROM "tracks" WHERE "id" IN (${named.map(literal).join(", ")})`)
        .all<{ id: number }>()
    : { results: [] };
  const existing = new Set(results.map((track) => track.id));
  const missing = ids.findIndex((id) => id === null || !existing.has(id));
  const kept = (missing === -1 ? ids : ids.slice(0, missing)) as number[];
  await db.batch([
    db
      .prepare(
        `UPDATE "playlists" SET "playlist_tracks_count" = COALESCE("playlist_tracks_count", 0) - (SELECT COUNT(*) FROM "playlist_tracks" WHERE "playlist_id" = ?1) WHERE "id" = ?1`,
      )
      .bind(playlistId),
    db.prepare(`DELETE FROM "playlist_tracks" WHERE "playlist_tracks"."playlist_id" = ?`).bind(playlistId),
    ...(kept.length ? insertEntries(db, playlistId, kept, 1, now) : []),
  ]);
  if (missing !== -1) throw new RailsCrash("Validation failed: Track must exist", 422);
}

export async function deletePlaylist({ db, user, params }: Request): Promise<XmlHash> {
  if (VIRTUAL_PLAYLISTS.has(params.get("id") ?? "")) throw new SubsonicError(70, "Cannot delete a virtual playlist");
  const playlist = await owned(db, user, params.get("id"));
  await db.batch([
    db.prepare(`DELETE FROM "playlist_tracks" WHERE "playlist_tracks"."playlist_id" = ?`).bind(playlist.id),
    db.prepare(`DELETE FROM "playlists" WHERE "playlists"."id" = ?`).bind(playlist.id),
  ]);
  return ok();
}

// A stored playlist saved in a new random order, or a virtual one given a new saved Shuffle; either
// answers as getPlaylist does, in the new order.
export async function shufflePlaylist(request: Request): Promise<XmlHash> {
  const { db, user, params } = request;
  const id = params.get("id");
  if (id === undefined || blank(id)) throw new SubsonicError(10, "Required parameter is missing: id");
  if (VIRTUAL_PLAYLISTS.has(id)) await reshuffle(db, user.id, id);
  else await shuffle(db, (await owned(db, user, id)).id);
  return getPlaylist(request);
}

// SmartPlaylistShuffle#reshuffle!: a new seed, drawn again until the order differs from the one shown
// before (with two or more tracks), saved for the user's list.
async function reshuffle(db: D1Database, userId: number, list: string) {
  const ids = await virtualTrackIds(db, userId, list);
  const saved = await db
    .prepare(`SELECT "id", "seed" FROM "smart_playlist_shuffles" WHERE "user_id" = ? AND "list" = ? LIMIT 1`)
    .bind(userId, list)
    .first<{ id: number; seed: number }>();
  const shown = JSON.stringify(saved ? arrange(ids, saved.seed) : ids);
  let seed: number;
  do seed = crypto.getRandomValues(new Uint32Array(1))[0]! >>> 1;
  while (ids.length >= 2 && JSON.stringify(arrange(ids, seed)) === shown);
  const now = railsTimestamp(new Date());
  if (!saved)
    await db
      .prepare(
        `INSERT INTO "smart_playlist_shuffles" ("user_id", "list", "seed", "created_at", "updated_at") VALUES (?, ?, ?, ?, ?)`,
      )
      .bind(userId, list, seed, now, now)
      .run();
  else if (seed !== saved.seed)
    await db
      .prepare(`UPDATE "smart_playlist_shuffles" SET "seed" = ?, "updated_at" = ? WHERE "id" = ?`)
      .bind(seed, now, saved.id)
      .run();
}

// current_user.playlists.find: the id cast as a WHERE casts it, else "Playlist not found".
async function owned(db: D1Database, user: User, id: string | undefined): Promise<StoredPlaylist> {
  const playlist = await db
    .prepare(
      `SELECT "playlists"."id", "playlists"."name" FROM "playlists" WHERE "playlists"."user_id" = ? AND "playlists"."id" = ? LIMIT 1`,
    )
    .bind(user.id, integerForWhere(id ?? ""))
    .first<StoredPlaylist>();
  if (!playlist) throw new SubsonicError(70, "Playlist not found");
  return playlist;
}
