import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { albums, artists, tracks } from "../db/schema";
import { ok, SubsonicError } from "./envelope";
import { starredTracks, trackEntry } from "./entries";
import type { Request } from "./methods";
import { audioFile, audioFileOf } from "./playable";
import type { XmlHash } from "./xml";

export async function getSong({ db, user, params }: Request): Promise<XmlHash> {
  const [row] = await drizzle(db)
    .select({ track: tracks, album: albums, artist: artists })
    .from(tracks)
    .innerJoin(audioFile, audioFileOf(tracks.id))
    .innerJoin(albums, eq(albums.id, tracks.albumId))
    .innerJoin(artists, eq(artists.id, tracks.artistId))
    .where(and(eq(tracks.userId, user.id), eq(tracks.id, params.id())));
  if (!row) throw new SubsonicError(70, "Song not found");
  return ok({ song: trackEntry(row, await starredTracks(db, user.id)) });
}
