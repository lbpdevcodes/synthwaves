import { literal } from "../db/literal";
import { toI } from "../lib/ruby";
import type { User } from "../db/schema";
import { SubsonicError, ok } from "./envelope";
import { songEntries } from "./entries";
import type { Request } from "./methods";
import { playlistTotals } from "./playlist-totals";
import { VIRTUAL_PLAYLISTS, virtualEntry, virtualSongIds } from "./virtual-playlists";
import type { XmlHash } from "./xml";

export type StoredPlaylist = { id: number; name: string };

// playlists_controller.rb#get_playlists: the virtual playlists, then the stored ones.
export async function getPlaylists({ db, user }: Request): Promise<XmlHash> {
  const virtual = await Promise.all([...VIRTUAL_PLAYLISTS.keys()].map((list) => virtualEntry(db, user, list)));
  const stored = await db
    .prepare(`SELECT "playlists".* FROM "playlists" WHERE "playlists"."user_id" = ${literal(user.id)}`)
    .all<StoredPlaylist>();
  const totals = await playlistTotals(db, user.id);
  return ok({ playlists: { playlist: [...virtual, ...stored.results.map((p) => storedEntry(p, user, totals))] } });
}

// Subsonic::PlaylistSerializer's entry.
export function storedEntry(playlist: StoredPlaylist, user: User, totals: Map<number, [number, number]>): XmlHash {
  const [songCount, duration] = totals.get(playlist.id) ?? [0, 0];
  return { id: String(playlist.id), name: playlist.name, songCount, duration, owner: user.emailAddress, public: false };
}

// playlists_controller.rb#get_playlist: a virtual playlist by name, or a stored one by id.
export async function getPlaylist({ db, user, params }: Request): Promise<XmlHash> {
  const list = params.get("id");
  if (list !== undefined && VIRTUAL_PLAYLISTS.has(list)) return ok({ playlist: await virtualPlaylist(db, user, list) });
  const playlist = await db
    .prepare(
      `SELECT "playlists".* FROM "playlists" WHERE "playlists"."user_id" = ${literal(user.id)}
       AND "playlists"."id" = ${literal(toI(params.get("id")))} LIMIT 1`,
    )
    .first<StoredPlaylist>();
  if (!playlist) throw new SubsonicError(70, "Playlist not found");
  const entry = await songEntries(db, user.id, await playableTrackIds(db, playlist.id));
  return ok({ playlist: { ...storedEntry(playlist, user, await playlistTotals(db, user.id)), entry } });
}

// Its tracks with audio, by position. A track with two audio attachments is one entry here.
async function playableTrackIds(db: D1Database, playlistId: number): Promise<number[]> {
  const rows = await db
    .prepare(
      `SELECT "playlist_tracks"."track_id" FROM "playlist_tracks" WHERE "playlist_tracks"."playlist_id" = ${literal(playlistId)}
       AND EXISTS (SELECT 1 FROM "active_storage_attachments" WHERE "active_storage_attachments"."record_type" = 'Track'
         AND "active_storage_attachments"."name" = 'audio_file'
         AND "active_storage_attachments"."record_id" = "playlist_tracks"."track_id")
       ORDER BY "playlist_tracks"."position" ASC`,
    )
    .raw<[number]>();
  return rows.map(([id]) => id);
}

async function virtualPlaylist(db: D1Database, user: User, list: string): Promise<XmlHash> {
  const entry = await songEntries(db, user.id, await virtualSongIds(db, user.id, list));
  return { ...(await virtualEntry(db, user, list)), entry };
}
