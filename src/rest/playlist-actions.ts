import type { Context } from "hono";
import { toI } from "../lib/ruby";
import { railsTimestamp } from "../lib/rails-time";
import type { SignedIn } from "./authentication";
import { merge, reorder, shuffle } from "./playlist-entries";
import { RailsCrash, railsParams, type ParamHash, type ParamValue } from "./rails-params";
import { findOwned } from "./records";
import { json } from "./respond";
import { playlistFull, type PlaylistRow } from "./serializers";

// The actions on a whole playlist's entries. Each reads params first (a body Rails can't parse is a
// 400), then finds the user's playlist from the path.
async function withPlaylist(
  c: Context<SignedIn>,
  act: (playlist: PlaylistRow, params: ParamHash) => Promise<Response>,
) {
  const params = await railsParams(c);
  const playlist = await findOwned<PlaylistRow>(c, "playlists", c.req.param("playlist_id"));
  if (!playlist) return json({ error: "Not found" }, 404);
  return act(playlist, params);
}

// PlaylistTrackOrdersController#update: playlist_track_ids, every entry once, become positions 1..N.
export const updateTrackOrder = (c: Context<SignedIn>) =>
  withPlaylist(c, async (playlist, params) => {
    const ids = params.playlist_track_ids;
    if (!Array.isArray(ids) || !ids.some((id) => id !== false && id !== null))
      return json({ error: "playlist_track_ids array required" }, 422);
    const order = ids.map(toInteger);
    const { results } = await c.env.DB.prepare(
      `SELECT "playlist_tracks"."id" FROM "playlist_tracks" WHERE "playlist_tracks"."playlist_id" = ?`,
    )
      .bind(playlist.id)
      .all<{ id: number }>();
    const sorted = (list: number[]) => [...list].sort((a, b) => a - b).join(",");
    if (sorted(order) !== sorted(results.map((entry) => entry.id)))
      return json({ error: "playlist_track_ids must list every entry in the playlist once" }, 422);
    await reorder(c.env.DB, playlist.id, order);
    return json({ reordered: ids.length });
  });

// to_i on a param: a number truncated, a string by how it starts; anything else is the NoMethodError
// Rails answers 500 for.
function toInteger(value: ParamValue): number {
  if (typeof value === "number") return Math.trunc(value);
  if (typeof value === "string") return toI(value);
  throw new RailsCrash("an id with no to_i");
}

// PlaylistShufflesController#create: { shuffled: the entry count }.
export const shufflePlaylist = (c: Context<SignedIn>) =>
  withPlaylist(c, async (playlist) => {
    await shuffle(c.env.DB, playlist.id);
    const count = await c.env.DB.prepare(
      `SELECT COUNT(*) AS n FROM "playlist_tracks" WHERE "playlist_tracks"."playlist_id" = ?`,
    )
      .bind(playlist.id)
      .first<number>("n");
    return json({ shuffled: count });
  });

// PlaylistMergesController#create: source_playlist_id folds into the path's playlist, which answers
// with its full view.
export const mergePlaylists = (c: Context<SignedIn>) =>
  withPlaylist(c, async (survivor, params) => {
    const source = await findOwned<PlaylistRow>(c, "playlists", params.source_playlist_id ?? null);
    if (!source) return json({ error: "Not found" }, 404);
    if (source.id === survivor.id) return json({ error: "Cannot merge a playlist into itself." }, 422);
    await merge(c.env.DB, survivor.id, source.id, railsTimestamp(new Date()));
    const reloaded = await c.env.DB.prepare(`SELECT "playlists".* FROM "playlists" WHERE "playlists"."id" = ? LIMIT 1`)
      .bind(survivor.id)
      .first<PlaylistRow>();
    return json(playlistFull(reloaded!));
  });
