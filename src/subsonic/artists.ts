import { and, asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { albums, artists, tracks } from "../db/schema";
import { ok, SubsonicError } from "./envelope";
import { albumEntry } from "./entries";
import type { Request } from "./methods";
import { audioFile, audioFileOf } from "./playable";
import type { XmlHash } from "./xml";

type Album = typeof albums.$inferSelect;
type Track = typeof tracks.$inferSelect;
interface AlbumWithPlayable {
  album: Album;
  playable: Track[];
}

export async function getArtist({ db, user, params }: Request): Promise<XmlHash> {
  const [artist] = await drizzle(db)
    .select()
    .from(artists)
    .where(and(eq(artists.userId, user.id), eq(artists.id, params.id())));
  if (!artist) throw new SubsonicError(70, "Artist not found");

  const listed =
    params.get("includeEmpty") === "true" ? await everyAlbum(db, artist.id) : await playableAlbums(db, artist.id);
  const album = listed.map(({ album, playable }) => albumEntry(album, artist, playable));
  return ok({ artist: { id: String(artist.id), name: artist.name, albumCount: album.length, album } });
}

// The artist's albums that have a playable track. Rails' eager load has no ORDER BY; SQLite
// drives it from the attachments index, so albums come in the order of their first playable
// track's id, and that order is kept here explicitly.
async function playableAlbums(db: D1Database, artistId: number): Promise<AlbumWithPlayable[]> {
  const rows = await playableTracks(db, artistId);
  return [...Map.groupBy(rows, (row) => row.album.id).values()].map((group) => ({
    album: group[0]!.album,
    playable: group.map((row) => row.track),
  }));
}

// includeEmpty=true: every album, in id order (Rails' plain artist.albums, which no index reorders).
async function everyAlbum(db: D1Database, artistId: number): Promise<AlbumWithPlayable[]> {
  const playable = Map.groupBy(await playableTracks(db, artistId), (row) => row.album.id);
  const every = await drizzle(db).select().from(albums).where(eq(albums.artistId, artistId)).orderBy(asc(albums.id));
  return every.map((album) => ({ album, playable: (playable.get(album.id) ?? []).map((row) => row.track) }));
}

function playableTracks(db: D1Database, artistId: number) {
  return drizzle(db)
    .select({ album: albums, track: tracks })
    .from(tracks)
    .innerJoin(audioFile, audioFileOf(tracks.id))
    .innerJoin(albums, eq(albums.id, tracks.albumId))
    .where(eq(albums.artistId, artistId))
    .orderBy(asc(tracks.id));
}
