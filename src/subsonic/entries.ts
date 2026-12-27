// The entries Subsonic answers are built from: Subsonic::TrackSerializer and AlbumSerializer.
import { and, asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { inIds } from "../db/id-list";
import { albums, artists, favorites, tracks } from "../db/schema";
import { epochSeconds, iso8601 } from "../lib/rails-time";
import { compact, floatSum } from "../lib/ruby";
import { audioFile, audioFileOf } from "./playable";
import type { XmlHash } from "./xml";

type Track = typeof tracks.$inferSelect;
type Album = typeof albums.$inferSelect;
type Artist = typeof artists.$inferSelect;

export interface TrackRow {
  track: Track;
  album: Album;
  artist: Artist;
}

const CONTENT_TYPES: Record<string, string> = {
  mp3: "audio/mpeg",
  flac: "audio/flac",
  ogg: "audio/ogg",
  m4a: "audio/mp4",
  aac: "audio/mp4",
  opus: "audio/opus",
};

// TrackSerializer.to_child. The artist is the track's own, which may differ from the album's.
export function trackEntry({ track, album, artist }: TrackRow, starred: Map<number, string>): XmlHash {
  return compact({
    id: String(track.id),
    parent: String(track.albumId),
    isDir: false,
    title: track.title,
    album: album.title,
    artist: artist.name,
    track: track.trackNumber,
    year: album.year,
    genre: album.genre,
    size: track.fileSize,
    contentType: CONTENT_TYPES[(track.fileFormat ?? "").toLowerCase()] ?? "audio/mpeg",
    suffix: track.fileFormat,
    duration: track.duration === null ? null : Math.trunc(track.duration),
    bitRate: track.bitrate,
    albumId: String(track.albumId),
    artistId: String(track.artistId),
    type: "music",
    starred: starred.has(track.id) ? iso8601(starred.get(track.id)!) : null,
  });
}

// AlbumSerializer.to_entry, given the album's playable tracks.
export function albumEntry(album: Album, artist: Artist, playable: Track[]): XmlHash {
  return compact({
    id: String(album.id),
    name: album.title,
    artist: artist.name,
    artistId: String(album.artistId),
    songCount: playable.length,
    duration: Math.trunc(floatSum(playable.map((track) => track.duration ?? 0))),
    year: album.year,
    genre: album.genre,
    coverArt: `${album.id}-${epochSeconds(album.updatedAt)}`,
  });
}

// When the user favorited each track, looked up once per request (User#favorited_times_for).
export async function starredTracks(db: D1Database, userId: number): Promise<Map<number, string>> {
  const rows = await drizzle(db)
    .select({ id: favorites.favorableId, at: favorites.createdAt })
    .from(favorites)
    .where(and(eq(favorites.userId, userId), eq(favorites.favorableType, "Track")));
  return new Map(rows.map((row) => [row.id, row.at]));
}

// The album entries for these ids, in this order: each album with its artist and playable tracks.
export async function albumEntries(db: D1Database, ids: number[]): Promise<XmlHash[]> {
  if (ids.length === 0) return [];
  const found = await drizzle(db)
    .select({ album: albums, artist: artists })
    .from(albums)
    .innerJoin(artists, eq(artists.id, albums.artistId))
    .where(inIds(albums.id, ids));
  const playable = await drizzle(db)
    .select({ track: tracks })
    .from(tracks)
    .innerJoin(audioFile, audioFileOf(tracks.id))
    .where(inIds(tracks.albumId, ids))
    .orderBy(asc(tracks.id));
  const byAlbum = Map.groupBy(playable, (row) => row.track.albumId);
  const byId = new Map(found.map((row) => [row.album.id, row]));
  return ids.map((id) => {
    const { album, artist } = byId.get(id)!;
    return albumEntry(
      album,
      artist,
      (byAlbum.get(id) ?? []).map((row) => row.track),
    );
  });
}

// The song entries for these track ids, in this order, repeats included.
export async function songEntries(db: D1Database, userId: number, ids: number[]): Promise<XmlHash[]> {
  if (ids.length === 0) return [];
  const byId = new Map<number, TrackRow>();
  for (const chunk of chunks([...new Set(ids)], SONGS_PER_STATEMENT)) {
    const rows = await drizzle(db)
      .select({ track: tracks, album: albums, artist: artists })
      .from(tracks)
      .innerJoin(albums, eq(albums.id, tracks.albumId))
      .innerJoin(artists, eq(artists.id, tracks.artistId))
      .where(inIds(tracks.id, chunk));
    for (const row of rows) byId.set(row.track.id, row);
  }
  const starred = await starredTracks(db, userId);
  return ids.map((id) => trackEntry(byId.get(id)!, starred));
}

// D1 caps a statement at 100 KB, so All Tracks (over 10,000 ids) loads in parts.
const SONGS_PER_STATEMENT = 2000;

function* chunks<T>(items: T[], size: number): Generator<T[]> {
  for (let start = 0; start < items.length; start += size) yield items.slice(start, start + size);
}
