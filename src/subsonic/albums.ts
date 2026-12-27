import { and, asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { albums, artists, tracks } from "../db/schema";
import { ok, SubsonicError } from "./envelope";
import { albumEntry, starredTracks, trackEntry } from "./entries";
import type { Request } from "./methods";
import { audioFile, audioFileOf } from "./playable";
import type { XmlHash } from "./xml";

export async function getAlbum({ db, user, params }: Request): Promise<XmlHash> {
  const [found] = await drizzle(db)
    .select({ album: albums, artist: artists })
    .from(albums)
    .innerJoin(artists, eq(artists.id, albums.artistId))
    .where(and(eq(albums.userId, user.id), eq(albums.id, params.id())));
  if (!found) throw new SubsonicError(70, "Album not found");

  const songs = await playableSongs(db, found.album.id);
  const starred = await starredTracks(db, user.id);
  const entry = albumEntry(found.album, found.artist, byId(songs.map((row) => row.track)));
  return ok({ album: { ...entry, song: songs.map((row) => trackEntry({ ...row, album: found.album }, starred)) } });
}

// The album's playable tracks with their own artists, in disc then track order. Rails orders by
// disc_number, track_number; its index breaks ties by rowid, so id does here.
function playableSongs(db: D1Database, albumId: number) {
  return drizzle(db)
    .select({ track: tracks, artist: artists })
    .from(tracks)
    .innerJoin(audioFile, audioFileOf(tracks.id))
    .innerJoin(artists, eq(artists.id, tracks.artistId))
    .where(eq(tracks.albumId, albumId))
    .orderBy(asc(tracks.discNumber), asc(tracks.trackNumber), asc(tracks.id));
}

// Rails sums an album's duration over its playable tracks as the database returns them, by id.
const byId = <T extends { id: number }>(rows: T[]) => [...rows].sort((a, b) => a.id - b.id);
