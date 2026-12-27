import type { Context } from "hono";
import { idLiterals } from "../db/id-list";
import { literal } from "../db/literal";
import { integerForWhere } from "../lib/ruby";
import { attachedBlobs } from "../storage/attachments";
import type { SignedIn } from "./authentication";
import { countsBy } from "./counts";
import { listPage, type Listing } from "./listing";
import { coverUrls, findOwned } from "./records";
import { allParams, type Params } from "./request-params";
import { json } from "./respond";
import { albumFull, trackSummary, type AlbumRow, type TrackRow } from "./serializers";

export const ALBUM_COLUMNS = [
  "id",
  "title",
  "artist_id",
  "year",
  "genre",
  "created_at",
  "updated_at",
  "youtube_playlist_url",
  "user_id",
  "musicbrainz_release_id",
] as const;

// AlbumsController#index: Rails' statements, with literal values.
export async function listAlbums(c: Context<SignedIn>): Promise<Response> {
  const params = await allParams(c);
  const { rows: albums, pagination } = await listPage<AlbumRow>(c, params, albumListing(c.get("user").id, params));
  return json({ albums: await fullAlbums(c, albums), pagination });
}

// The user's albums, filtered by q (a title fragment) and artist_id.
export function albumListing(userId: number, params: Params): Listing {
  const where = [`"albums"."user_id" = ${literal(userId)}`];
  const q = params.get("q");
  if (q?.trim()) where.push(`(albums.title LIKE ${literal(`%${q}%`)})`);
  const artistId = params.get("artist_id");
  if (artistId?.trim()) where.push(`"albums"."artist_id" = ${literal(integerForWhere(artistId))}`);
  return { table: "albums", columns: ALBUM_COLUMNS, where };
}

// AlbumsController#show: the album, its tracks by disc and number, and their summed duration.
export async function showAlbum(c: Context<SignedIn>): Promise<Response> {
  const album = await findOwned<AlbumRow>(c, "albums");
  if (!album) return json({ error: "Not found" }, 404);
  return json(await albumWithTracks(c, album));
}

// The album's :full view, its tracks by disc and number (:summary), and their summed duration.
export async function albumWithTracks(c: Context<SignedIn>, album: AlbumRow) {
  const tracksOf = `FROM "tracks" WHERE "tracks"."album_id" = ${literal(album.id)}`;
  const [[full], totalDuration, { results: tracks }] = await Promise.all([
    fullAlbums(c, [album]),
    c.env.DB.prepare(`SELECT SUM("tracks"."duration") AS total ${tracksOf}`).first<number | null>("total"),
    c.env.DB.prepare(
      `SELECT "tracks".* ${tracksOf} ORDER BY "tracks"."disc_number" ASC, "tracks"."track_number" ASC`,
    ).all<TrackRow>(),
  ]);
  const withAudio = await attachedBlobs(
    c.env.DB,
    "Track",
    "audio_file",
    tracks.map((track) => track.id),
  );
  return {
    ...full,
    total_duration: totalDuration ?? 0,
    tracks: tracks.map((track) => trackSummary(track, withAudio.has(track.id))),
  };
}

export const fullAlbum = async (c: Context<SignedIn>, album: AlbumRow) => (await fullAlbums(c, [album]))[0]!;

export async function fullAlbums(c: Context<SignedIn>, albums: AlbumRow[]) {
  const ids = albums.map((album) => album.id);
  const artistIds = [...new Set(albums.map((album) => album.artist_id))];
  const [tracks, covers, { results: artists }] = await Promise.all([
    countsBy(c.env.DB, "tracks", "album_id", ids),
    coverUrls(c, ids),
    c.env.DB.prepare(
      `SELECT "artists"."id", "artists"."name" FROM "artists" WHERE "artists"."id" IN (${idLiterals(artistIds)})`,
    ).all<{
      id: number;
      name: string;
    }>(),
  ]);
  const artistOf = new Map(artists.map((artist) => [artist.id, artist]));
  return albums.map((album) =>
    albumFull(album, artistOf.get(album.artist_id)!, tracks(album.id), covers.get(album.id) ?? null),
  );
}
