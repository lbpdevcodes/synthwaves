import type { Context } from "hono";
import { idLiterals } from "../db/id-list";
import { literal } from "../db/literal";
import { downcase, integerForWhere, toI } from "../lib/ruby";
import { attachedBlob, attachedBlobs } from "../storage/attachments";
import { blobRedirectUrl } from "../storage/blob-redirect";
import type { SignedIn } from "./authentication";
import { listPage, type Listing } from "./listing";
import { findOwned } from "./records";
import { allParams, type Params } from "./request-params";
import { json } from "./respond";
import { trackFull, type TagRef, type TrackRow } from "./serializers";

export const TRACK_COLUMNS = [
  "id",
  "title",
  "album_id",
  "artist_id",
  "track_number",
  "disc_number",
  "duration",
  "file_format",
  "file_size",
  "bitrate",
  "created_at",
  "updated_at",
  "youtube_video_id",
  "lyrics",
  "download_status",
  "download_error",
  "user_id",
  "apple_music_id",
  "isrc",
  "content_rating",
  "language",
  "release_year",
  "enrichment_status",
  "enriched_at",
  "musicbrainz_recording_id",
  "musicbrainz_enrichment_status",
  "musicbrainz_enriched_at",
  "loudness_lufs",
  "loudness_gain_db",
] as const;

const GENRE_JOINS = `INNER JOIN "taggings" ON "taggings"."taggable_type" = 'Track' AND "taggings"."taggable_id" = "tracks"."id" INNER JOIN tags ON tags.id = taggings.tag_id `;

const notFound = () => json({ error: "Not found" }, 404);

// TracksController#index, with each filter as Rails' SQL prints it on the copy.
export async function listTracks(c: Context<SignedIn>): Promise<Response> {
  const params = await allParams(c);
  const { rows, pagination } = await listPage<TrackRow>(c, params, trackListing(c.get("user").id, params));
  return json({ tracks: await fullTracks(c.env.DB, rows), pagination });
}

// The user's tracks, filtered by q (full-text), album_id, artist_id, genre, language and decade.
export function trackListing(userId: number, params: Params): Listing {
  const present = (name: string) => {
    const value = params.get(name);
    return value?.trim() ? value : undefined;
  };
  const where = [`"tracks"."user_id" = ${literal(userId)}`];
  const q = present("q");
  const match = q === undefined ? undefined : ftsQuery(q);
  if (match)
    where.push(
      `(tracks.id IN (SELECT CAST(track_id AS INTEGER) FROM tracks_search WHERE tracks_search MATCH ${literal(match)}))`,
    );
  for (const column of ["album_id", "artist_id"]) {
    const value = present(column);
    if (value !== undefined) where.push(`"tracks"."${column}" = ${literal(integerForWhere(value))}`);
  }
  const genre = present("genre");
  if (genre !== undefined) where.push(`"tags"."tag_type" = 'genre' AND "tags"."name" = ${literal(downcase(genre))}`);
  const language = present("language");
  if (language !== undefined) where.push(`"tracks"."language" = ${literal(language)}`);
  const decade = present("decade");
  if (decade !== undefined) where.push(`"tracks"."release_year" BETWEEN ${toI(decade)} AND ${toI(decade) + 9}`);
  return {
    table: "tracks",
    columns: TRACK_COLUMNS,
    where,
    ...(genre === undefined ? {} : { joins: GENRE_JOINS, distinct: true }),
  };
}

// TracksController#show: the :detail view, with the track's tags in taggings order.
export async function showTrack(c: Context<SignedIn>): Promise<Response> {
  const track = await findOwned<TrackRow>(c, "tracks");
  if (!track) return notFound();
  return json(await trackDetail(c.env.DB, track));
}

// TrackSerializer view :full.
export const fullTrack = async (db: D1Database, track: TrackRow) => (await fullTracks(db, [track]))[0]!;

// TrackSerializer view :detail: :full with the track's tags, in taggings order.
export async function trackDetail(db: D1Database, track: TrackRow) {
  const { results: taggings } = await db
    .prepare(
      `SELECT "taggings".* FROM "taggings" WHERE "taggings"."taggable_id" = ${literal(track.id)} AND "taggings"."taggable_type" = 'Track'`,
    )
    .all<{ id: number; tag_id: number }>();
  const { results: tags } = await db
    .prepare(
      `SELECT "tags".* FROM "tags" WHERE "tags"."id" IN (${idLiterals([...new Set(taggings.map((tagging) => tagging.tag_id))])})`,
    )
    .all<{ id: number; name: string; tag_type: string }>();
  const tagOf = new Map(tags.map((tag) => [tag.id, tag]));
  const refs: TagRef[] = taggings.map((tagging) => {
    const tag = tagOf.get(tagging.tag_id)!;
    return { tagging_id: tagging.id, name: tag.name, tag_type: tag.tag_type };
  });

  return (await fullTracks(db, [track], refs))[0]!;
}

// TracksController#stream: the audio's permanent URL, its type and its size.
export async function streamTrack(c: Context<SignedIn>): Promise<Response> {
  const track = await findOwned<TrackRow>(c, "tracks");
  if (!track) return notFound();
  const audio = await attachedBlob(c.env.DB, "Track", track.id, "audio_file");
  if (!audio) return json({ error: "No audio file attached" }, 404);

  return json({
    url: await blobRedirectUrl(new URL(c.req.url).origin, c.env, audio),
    content_type: audio.content_type,
    file_size: audio.byte_size,
  });
}

// Track.search: each word, without "*() characters, as a quoted prefix. No words, no filter.
function ftsQuery(query: string): string | undefined {
  const terms = query
    .replace(/["*()]/g, "")
    .split(/[ \t\n\v\f\r]+/)
    .filter(Boolean);
  return terms.length ? terms.map((term) => `"${term}"*`).join(" ") : undefined;
}

export async function fullTracks(db: D1Database, tracks: TrackRow[], tags?: TagRef[]) {
  const [audio, refsOf] = await Promise.all([
    attachedBlobs(
      db,
      "Track",
      "audio_file",
      tracks.map((track) => track.id),
    ),
    trackRefs(db, tracks),
  ]);
  return tracks.map((track) => trackFull(track, refsOf(track), audio.has(track.id), tags));
}

// includes(:artist, :album): each track's album and artist, loaded once for the whole list.
export async function trackRefs(db: D1Database, tracks: TrackRow[]) {
  const ofEach = (column: "album_id" | "artist_id") => idLiterals([...new Set(tracks.map((track) => track[column]))]);
  const [{ results: albums }, { results: artists }] = await Promise.all([
    db
      .prepare(`SELECT "albums"."id", "albums"."title" FROM "albums" WHERE "albums"."id" IN (${ofEach("album_id")})`)
      .all<{ id: number; title: string }>(),
    db
      .prepare(
        `SELECT "artists"."id", "artists"."name" FROM "artists" WHERE "artists"."id" IN (${ofEach("artist_id")})`,
      )
      .all<{ id: number; name: string }>(),
  ]);
  const albumOf = new Map(albums.map((album) => [album.id, album]));
  const artistOf = new Map(artists.map((artist) => [artist.id, artist]));
  return (track: TrackRow) => ({ album: albumOf.get(track.album_id)!, artist: artistOf.get(track.artist_id)! });
}
