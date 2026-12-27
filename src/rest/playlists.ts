import type { Context } from "hono";
import { idLiterals } from "../db/id-list";
import { literal } from "../db/literal";
import { railsTimestamp } from "../lib/rails-time";
import { blank } from "../lib/ruby";
import { attachedBlobs } from "../storage/attachments";
import { castText } from "./active-model";
import type { SignedIn } from "./authentication";
import { listPage, pageOf, type Listing } from "./listing";
import { Page } from "./pagination";
import { findOwned } from "./records";
import { addTracks, tracksNamed } from "./playlist-entries";
import { permitScalars, present, railsParams, requireHash } from "./rails-params";
import { allParams, type Params } from "./request-params";
import { json } from "./respond";
import { playlistEntry, playlistFull, type PlaylistRow, type PlaylistTrackRow, type TrackRow } from "./serializers";
import { trackRefs } from "./tracks";

const COLUMNS = ["id", "name", "user_id", "created_at", "updated_at", "playlist_tracks_count"] as const;

// wrap_parameters: a flat JSON body's Playlist attributes also arrive under "playlist".
const WRAPPING = { key: "playlist", attributes: COLUMNS };

// PlaylistsController#index: Rails' statements, with literal values.
export async function listPlaylists(c: Context<SignedIn>): Promise<Response> {
  const params = await allParams(c);
  const { rows, pagination } = await listPage<PlaylistRow>(c, params, playlistListing(c.get("user").id, params));
  return json({ playlists: rows.map(playlistFull), pagination });
}

// The user's playlists, filtered by q (a name fragment).
export function playlistListing(userId: number, params: Params): Listing {
  const where = [`"playlists"."user_id" = ${literal(userId)}`];
  const q = params.get("q");
  if (q?.trim()) where.push(`(playlists.name LIKE ${literal(`%${q}%`)})`);
  return { table: "playlists", columns: COLUMNS, where };
}

// PlaylistsController#show: the playlist, its total duration, and a page of its entries by position,
// 50 to a page unless asked.
export async function showPlaylist(c: Context<SignedIn>): Promise<Response> {
  const playlist = await findOwned<PlaylistRow>(c, "playlists");
  if (!playlist) return json({ error: "Not found" }, 404);
  const db = c.env.DB;
  const inPlaylist = `"playlist_tracks"."playlist_id" = ${literal(playlist.id)}`;

  const [{ rows: entries, pagination }, totalDuration] = await Promise.all([
    pageOf<PlaylistTrackRow>(db, new Page(await allParams(c), 50), {
      table: "playlist_tracks",
      where: [inPlaylist],
      order: `ORDER BY "playlist_tracks"."position" ASC`,
    }),
    db
      .prepare(
        `SELECT SUM("tracks"."duration") AS total FROM "tracks" INNER JOIN "playlist_tracks" ON "tracks"."id" = "playlist_tracks"."track_id" WHERE ${inPlaylist}`,
      )
      .first<number | null>("total"),
  ]);

  return json({
    ...playlistFull(playlist),
    total_duration: totalDuration ?? 0,
    tracks: await entriesWithTracks(db, entries),
    pagination,
  });
}

// includes(track: [:artist, :album, :audio_file_attachment]) for a page of entries.
export async function entriesWithTracks(db: D1Database, entries: PlaylistTrackRow[]) {
  const ids = [...new Set(entries.map((entry) => entry.track_id))];
  const { results: tracks } = await db
    .prepare(`SELECT "tracks".* FROM "tracks" WHERE "tracks"."id" IN (${idLiterals(ids)})`)
    .all<TrackRow>();
  const [audio, refsOf] = await Promise.all([attachedBlobs(db, "Track", "audio_file", ids), trackRefs(db, tracks)]);
  const trackOf = new Map(tracks.map((track) => [track.id, track]));
  return entries.map((entry) => {
    const track = trackOf.get(entry.track_id)!;
    return playlistEntry(entry, track, refsOf(track), audio.has(track.id));
  });
}

// PlaylistsController#create: the playlist from params.require(:playlist).permit(:name), then the
// user's tracks from track_ids, in the order given.
export async function createPlaylist(c: Context<SignedIn>): Promise<Response> {
  const params = await railsParams(c, WRAPPING);
  const name = permittedName(params, null);
  if (name === null) return nameCantBeBlank();

  const db = c.env.DB;
  const now = railsTimestamp(new Date());
  const id = (await db
    .prepare(
      `INSERT INTO "playlists" ("name", "user_id", "created_at", "updated_at", "playlist_tracks_count") VALUES (?, ?, ?, ?, 0) RETURNING "id"`,
    )
    .bind(name, c.get("user").id, now, now)
    .first<number>("id"))!;
  // add_tracks_if_present
  if (present(params.track_ids)) await addTracks(db, id, await tracksNamed(c, params.track_ids!), now);
  return json(playlistFull((await findPlaylist(db, id))!), 201);
}

// PlaylistsController#update: a new name, saved only when it changed. Rails reads params (a body it
// can't parse is a 400) before it finds the playlist.
export async function updatePlaylist(c: Context<SignedIn>): Promise<Response> {
  const params = await railsParams(c, WRAPPING);
  const playlist = await findOwned<PlaylistRow>(c, "playlists");
  if (!playlist) return json({ error: "Not found" }, 404);
  const name = permittedName(params, playlist.name);
  if (name === null) return nameCantBeBlank();
  if (name === playlist.name) return json(playlistFull(playlist));

  const updated = await c.env.DB.prepare(
    `UPDATE "playlists" SET "name" = ?, "updated_at" = ? WHERE "playlists"."id" = ? RETURNING *`,
  )
    .bind(name, railsTimestamp(new Date()), playlist.id)
    .first<PlaylistRow>();
  return json(playlistFull(updated!));
}

// PlaylistsController#destroy: the playlist and its entries (dependent: :destroy).
export async function destroyPlaylist(c: Context<SignedIn>): Promise<Response> {
  await railsParams(c);
  const playlist = await findOwned<PlaylistRow>(c, "playlists");
  if (!playlist) return json({ error: "Not found" }, 404);
  const db = c.env.DB;
  await db.batch([
    db.prepare(`DELETE FROM "playlist_tracks" WHERE "playlist_tracks"."playlist_id" = ?`).bind(playlist.id),
    db.prepare(`DELETE FROM "playlists" WHERE "playlists"."id" = ?`).bind(playlist.id),
  ]);
  return new Response(null, { status: 204 });
}

// The name params.require(:playlist).permit(:name) gives, cast as a string attribute, else the
// current one; null when that is blank, which `validates :name, presence: true` refuses.
function permittedName(params: Awaited<ReturnType<typeof railsParams>>, current: string | null): string | null {
  const permitted = permitScalars(requireHash(params, "playlist"), ["name"]);
  const name = Object.hasOwn(permitted, "name") ? castText(permitted.name!) : current;
  return name === null || blank(name) ? null : name;
}

const nameCantBeBlank = () => json({ errors: ["Name can't be blank"] }, 422);

const findPlaylist = (db: D1Database, id: number) =>
  db.prepare(`SELECT "playlists".* FROM "playlists" WHERE "playlists"."id" = ? LIMIT 1`).bind(id).first<PlaylistRow>();
