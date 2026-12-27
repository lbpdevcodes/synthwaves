import type { Context } from "hono";
import { literal } from "../db/literal";
import { railsTimestamp } from "../lib/rails-time";
import type { SignedIn } from "./authentication";
import { addTrack, addTracks, removeTrack, tracksNamed } from "./playlist-entries";
import { idParam, present, railsParams, type ParamHash } from "./rails-params";
import { findOwned } from "./records";
import { json } from "./respond";
import type { PlaylistRow, PlaylistTrackRow } from "./serializers";

// PlaylistTracksController#create: the first of track_ids, album_id and track_id that is present.
// Rails reads params (a body it can't parse is a 400) before it finds the playlist.
export async function createPlaylistTracks(c: Context<SignedIn>): Promise<Response> {
  const params = await railsParams(c);
  const playlist = await findOwned<PlaylistRow>(c, "playlists", c.req.param("playlist_id"));
  if (!playlist) return json({ error: "Not found" }, 404);
  const now = railsTimestamp(new Date());

  if (present(params.track_ids))
    return added(c, playlist, await addTracks(c.env.DB, playlist.id, await tracksNamed(c, params.track_ids!), now));
  if (present(params.album_id)) return addAlbum(c, playlist, params, now);
  if (present(params.track_id)) return addOne(c, playlist, params, now);
  return json({ error: "track_id, track_ids, or album_id required" }, 422);
}

// add_album_tracks: the user's album's tracks by disc, then track number, as Rails orders them.
async function addAlbum(c: Context<SignedIn>, playlist: PlaylistRow, params: ParamHash, now: string) {
  const album = await findOwned<{ id: number }>(c, "albums", params.album_id);
  if (!album) return json({ error: "Album not found" }, 404);
  const { results } = await c.env.DB.prepare(
    `SELECT "tracks"."id" FROM "tracks" WHERE "tracks"."album_id" = ${literal(album.id)} ORDER BY "tracks"."disc_number" ASC, "tracks"."track_number" ASC`,
  ).all<{ id: number }>();
  return added(
    c,
    playlist,
    await addTracks(
      c.env.DB,
      playlist.id,
      results.map((track) => track.id),
      now,
    ),
  );
}

// add_single_track: 201 when the track goes in, 200 with nothing added when it was there.
async function addOne(c: Context<SignedIn>, playlist: PlaylistRow, params: ParamHash, now: string) {
  const track = await findOwned<{ id: number }>(c, "tracks", params.track_id);
  if (!track) return json({ error: "Track not found" }, 404);
  if (!(await addTrack(c.env.DB, playlist.id, track.id, now)))
    return json({ added: 0, tracks_count: playlist.playlist_tracks_count });
  return added(c, playlist, 1);
}

// { added, tracks_count } from @playlist.reload, with 201.
async function added(c: Context<SignedIn>, playlist: PlaylistRow, count: number) {
  const tracksCount = await c.env.DB.prepare(
    `SELECT "playlist_tracks_count" FROM "playlists" WHERE "playlists"."id" = ?`,
  )
    .bind(playlist.id)
    .first<number>("playlist_tracks_count");
  return json({ added: count, tracks_count: tracksCount }, 201);
}

// PlaylistTracksController#destroy: one entry of the user's playlist, by its own id.
export async function destroyPlaylistTrack(c: Context<SignedIn>): Promise<Response> {
  await railsParams(c);
  const playlist = await findOwned<PlaylistRow>(c, "playlists", c.req.param("playlist_id"));
  if (!playlist) return json({ error: "Not found" }, 404);
  const entry = await c.env.DB.prepare(
    `SELECT "playlist_tracks".* FROM "playlist_tracks" WHERE "playlist_tracks"."playlist_id" = ${literal(playlist.id)} AND "playlist_tracks"."id" = ${literal(idParam(c.req.param("id") ?? ""))} LIMIT 1`,
  ).first<PlaylistTrackRow>();
  if (!entry) return json({ error: "Not found" }, 404);
  await removeTrack(c.env.DB, entry);
  return new Response(null, { status: 204 });
}
