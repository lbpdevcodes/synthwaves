import { literal } from "../db/literal";
import { arrangeSaved } from "./smart-playlist-shuffle";
import { truncatedSum } from "./playlist-totals";
import type { User } from "../db/schema";
import type { XmlHash } from "./xml";

// Subsonic::VirtualPlaylist: lists the server builds for each user, which clients list and play like
// stored playlists. Each statement is the one Rails runs.
export const VIRTUAL_PLAYLISTS = new Map([
  ["all", "All Tracks"],
  ["podcasts", "Podcasts"],
  ["favorites", "Favorites"],
]);

const PLAYABLE = `INNER JOIN "active_storage_attachments" ON "active_storage_attachments"."record_type" = 'Track'
  AND "active_storage_attachments"."name" = 'audio_file' AND "active_storage_attachments"."record_id" = "tracks"."id"`;

// FROM and WHERE of each list's playable tracks. A track with two audio attachments joins twice, as in Rails.
function members(list: string, userId: number): string {
  const user = literal(userId);
  switch (list) {
    case "all":
      return `FROM "tracks" INNER JOIN "artists" ON "artists"."id" = "tracks"."artist_id" ${PLAYABLE}
        WHERE "tracks"."user_id" = ${user} AND "artists"."category" = 'music'`;
    case "podcasts":
      return `FROM "tracks" ${PLAYABLE} WHERE "tracks"."user_id" = ${user} AND "tracks"."id" IN (${recentEpisodes(user)})`;
    default:
      return `FROM "tracks" INNER JOIN "favorites" ON "tracks"."id" = "favorites"."favorable_id" ${PLAYABLE}
        WHERE "favorites"."user_id" = ${user} AND "favorites"."favorable_type" = 'Track'`;
  }
}

// The newest five playable episodes of each show, ranked in one query.
const recentEpisodes = (user: string) => `SELECT "tracks"."id" FROM (SELECT "tracks"."id", ROW_NUMBER() OVER
  (PARTITION BY tracks.artist_id ORDER BY tracks.created_at DESC, tracks.id DESC) AS place FROM "tracks"
  INNER JOIN "artists" ON "artists"."id" = "tracks"."artist_id" ${PLAYABLE}
  WHERE "tracks"."user_id" = ${user} AND "artists"."category" = 'podcast') AS tracks WHERE (place <= 5)`;

// Its getPlaylists entry, counted in one statement.
export async function virtualEntry(db: D1Database, user: User, list: string): Promise<XmlHash> {
  const totals = await db
    .prepare(`SELECT COUNT(*), SUM(tracks.duration) ${members(list, user.id)} LIMIT 1`)
    .raw<[number, number | null]>();
  const [songCount, duration] = totals[0]!;
  return {
    id: list,
    name: VIRTUAL_PLAYLISTS.get(list)!,
    songCount,
    duration: truncatedSum(duration),
    owner: user.emailAddress,
    public: false,
  };
}

// Each list's order. Rails orders All Tracks by title alone and Podcasts by created_at alone; its plans
// read the tracks in id order and SQLite's sort keeps ties in the order it read them, so naming the id
// makes that order plain (checked against Rails on the production copy).
const ORDER = new Map([
  ["all", `"tracks"."title" ASC, "tracks"."id" ASC`],
  ["podcasts", `"tracks"."created_at" DESC, "tracks"."id" ASC`],
  ["favorites", `favorites.created_at DESC, favorites.id DESC`],
]);

// Its songs' ids, in its order or the user's saved Shuffle of it. Rails eager-loads All Tracks, which
// drops a track's repeat; the other lists load plainly and keep it.
export async function virtualSongIds(db: D1Database, userId: number, list: string): Promise<number[]> {
  const ids = await virtualTrackIds(db, userId, list);
  return arrangeSaved(db, userId, list, list === "all" ? [...new Set(ids)] : ids);
}

// tracks.pluck(:id): the list's playable track ids in its own order, a repeat kept.
export async function virtualTrackIds(db: D1Database, userId: number, list: string): Promise<number[]> {
  const rows = await db
    .prepare(`SELECT "tracks"."id" ${members(list, userId)} ORDER BY ${ORDER.get(list)!}`)
    .raw<[number]>();
  return rows.map(([id]) => id);
}
