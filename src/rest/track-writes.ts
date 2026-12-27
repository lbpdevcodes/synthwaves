import type { Context } from "hono";
import { literal } from "../db/literal";
import { railsTimestamp } from "../lib/rails-time";
import { blank } from "../lib/ruby";
import { castFloat, castInteger, castText, storedFloat } from "./active-model";
import type { SignedIn } from "./authentication";
import { destroyTracks } from "./cascade";
import { artistIdSql, isNew, makeArtist, namedArtist, type FoundArtist, type NewArtist } from "./named-artist";
import { paramToS, permitScalars, present, railsParams, requireHash, type Scalar } from "./rails-params";
import { findOwned } from "./records";
import { json } from "./respond";
import { reindexTracks } from "./search-index";
import type { TrackRow } from "./serializers";
import { createFromSignedBlob, createFromUpload } from "./track-uploads";
import { TRACK_COLUMNS, fullTrack, trackDetail } from "./tracks";
import { queueEnrichment } from "../work/queue";

const WRAPPING = { key: "track", attributes: TRACK_COLUMNS };
const CREATE_PERMITTED = [
  "title",
  "artist_id",
  "album_id",
  "track_number",
  "disc_number",
  "duration",
  "bitrate",
  "file_format",
  "file_size",
  "lyrics",
];
const UPDATE_PERMITTED = [
  "title",
  "artist_name",
  "album_title",
  "track_number",
  "disc_number",
  "lyrics",
  "language",
  "release_year",
  "content_rating",
];

type Attributes = Record<string, Scalar>;
type Owned = { id: number; user_id: number };
// A column's new value: a value to bind, or SQL for a row the same batch makes.
type Assignment = { value: string | number | null } | { sql: string };

// TracksController#create: an upload, a direct upload, or track params, in that order.
export async function createTrack(c: Context<SignedIn>): Promise<Response> {
  const params = await railsParams(c, WRAPPING);
  if (present(params.audio_file)) return createFromUpload(c, params.audio_file!);
  if (present(params.signed_blob_id)) return createFromSignedBlob(c, params);
  if (!present(params.track)) return json({ error: "audio_file, signed_blob_id, or track params required" }, 422);
  return createFromParams(c, permitScalars(requireHash(params, "track"), CREATE_PERMITTED));
}

// create_from_params: current_user.tracks.build(track_create_params), saved, then add_to_search_index.
// Rails also enqueues MusicBrainz enrichment for the Worker's manual or fallback runs.
async function createFromParams(c: Context<SignedIn>, attributes: Attributes): Promise<Response> {
  const db = c.env.DB;
  const integer = (key: string) => (attributes[key] === undefined ? null : castInteger(attributes[key]));
  const text = (key: string) => (attributes[key] === undefined ? null : castText(attributes[key]));
  const [album, artist] = await Promise.all([
    owned(db, "albums", integer("album_id")),
    owned(db, "artists", integer("artist_id")),
  ]);
  const title = text("title");
  const errors = [
    ...(album ? [] : ["Album must exist"]),
    ...(artist ? [] : ["Artist must exist"]),
    ...(title === null || blank(title) ? ["Title can't be blank"] : []),
    ...inOtherLibrary(c, { Album: album, Artist: artist }),
  ];
  if (errors.length) return json({ errors }, 422);

  const now = railsTimestamp(new Date());
  const columns: Record<string, string | number | null> = {
    title,
    album_id: album!.id,
    artist_id: artist!.id,
    track_number: integer("track_number"),
    // Left out, the column's default of 1 applies.
    ...(attributes.disc_number === undefined ? {} : { disc_number: integer("disc_number") }),
    duration: storedFloat(attributes.duration === undefined ? null : castFloat(attributes.duration)),
    file_format: text("file_format"),
    file_size: integer("file_size"),
    bitrate: integer("bitrate"),
    lyrics: text("lyrics"),
    created_at: now,
    updated_at: now,
    user_id: c.get("user").id,
  };
  const names = Object.keys(columns);
  const [made] = await db.batch([
    db
      .prepare(
        `INSERT INTO "tracks" (${names.map((name) => `"${name}"`).join(", ")}) VALUES (${names.map(() => "?").join(", ")}) RETURNING *`,
      )
      .bind(...Object.values(columns)),
    reindexTracks(db, `"tracks"."id" = (SELECT max("id") FROM "tracks")`),
    queueEnrichment(db, `(SELECT max("id") FROM "tracks")`),
  ]);
  return json(await fullTrack(db, (made!.results as TrackRow[])[0]!), 201);
}

const owned = (db: D1Database, table: "albums" | "artists", id: number | null) =>
  id === null
    ? null
    : db.prepare(`SELECT "id", "user_id" FROM "${table}" WHERE "id" = ? LIMIT 1`).bind(id).first<Owned>();

const inOtherLibrary = (c: Context<SignedIn>, records: Record<string, Owned | null>) =>
  Object.entries(records)
    .filter(([, record]) => record && record.user_id !== c.get("user").id)
    .map(([name]) => `${name} must be in the same library`);

// TracksController#update, through TrackUpdate: the track found (404) before its params are read. Title,
// year, artist and album go through TrackRetagService, then the plain fields save, all in one
// transaction. TrackUpdate saves the track twice, and the second save clears saved_changes before the
// after_update_commit check, so tracks_search never changes here (SYN-152).
export async function updateTrack(c: Context<SignedIn>): Promise<Response> {
  const params = await railsParams(c, WRAPPING);
  const track = await findOwned<TrackRow>(c, "tracks");
  if (!track) return json({ error: "Not found" }, 404);
  const attributes = permitScalars(requireHash(params, "track"), UPDATE_PERMITTED);
  const retagged = await retag(c, track, attributes);
  if ("errors" in retagged) return json({ errors: retagged.errors }, 422);
  const assignments = { ...retagged.assignments, ...plainAssignments(attributes) };
  const current = track as unknown as Record<string, unknown>;
  const changes = Object.entries(assignments).filter(
    ([column, next]) => "sql" in next || next.value !== current[column],
  );
  if (!changes.length) return json(await trackDetail(c.env.DB, track));

  const db = c.env.DB;
  const now = railsTimestamp(new Date());
  const made = [...makeArtist(c, retagged.artist, now), ...makeAlbum(c, retagged.album, retagged.artist, now)];
  const set = changes.map(([column, next]) => `"${column}" = ${"sql" in next ? next.sql : "?"}`);
  const values = changes.flatMap(([, next]) => ("sql" in next ? [] : [next.value]));
  const saved = await db.batch([
    ...made,
    db
      .prepare(`UPDATE "tracks" SET ${[...set, `"updated_at" = ?`].join(", ")} WHERE "tracks"."id" = ? RETURNING *`)
      .bind(...values, now, track.id),
  ]);
  return json(await trackDetail(db, (saved[made.length]!.results as TrackRow[])[0]!));
}

// TrackDestroy: the track and what hangs off it (src/rest/cascade.ts).
export async function destroyTrack(c: Context<SignedIn>): Promise<Response> {
  await railsParams(c);
  const track = await findOwned<TrackRow>(c, "tracks");
  if (!track) return json({ error: "Not found" }, 404);
  await c.env.DB.batch(destroyTracks(c.env.DB, `SELECT ${literal(track.id)}`));
  return new Response(null, { status: 204 });
}

type NewAlbum = { title: string };
type Retagged =
  | { errors: string[] }
  | { assignments: Record<string, Assignment>; artist: FoundArtist | NewArtist | null; album: Owned | NewAlbum | null };

// TrackUpdate's retag_tags, then TrackRetagService. title and release_year go through to_s (nil is "",
// true is "true"); a blank artist or album name is dropped. A new artist moves the track to the album
// of the same title under that artist, and a named album moves it too, each found or created.
async function retag(c: Context<SignedIn>, track: TrackRow, attributes: Attributes): Promise<Retagged> {
  const given = (key: string) => attributes[key] !== undefined;
  const named = (key: string) => (given(key) && present(attributes[key]) ? attributes[key] : undefined);
  const title = given("title") ? paramToS(attributes.title) : undefined;
  const artistName = named("artist_name");
  const albumTitle = named("album_title");
  if (title === undefined && !given("release_year") && artistName === undefined && albumTitle === undefined)
    return { assignments: {}, artist: null, album: null };

  let artist: FoundArtist | NewArtist = { id: track.artist_id, user_id: c.get("user").id };
  if (artistName !== undefined) {
    const found = await namedArtist(c, artistName);
    if (found === "taken") return { errors: ["Name has already been taken"] };
    artist = found;
  }
  const moving = albumTitle !== undefined || isNew(artist) || artist.id !== track.artist_id;
  const album = moving ? await namedAlbum(c, albumTitle ?? (await albumTitleOf(c.env.DB, track)), artist) : null;
  if (title !== undefined && blank(title)) return { errors: ["Title can't be blank"] };

  const assignments: Record<string, Assignment> = {};
  if (title !== undefined) assignments.title = { value: title };
  if (given("release_year")) assignments.release_year = { value: castInteger(paramToS(attributes.release_year)) };
  if (moving) {
    assignments.artist_id = isNew(artist) ? { sql: artistIdSql(c, artist) } : { value: artist.id };
    assignments.album_id = "title" in album! ? { sql: albumIdSql(c, album, artist) } : { value: album!.id };
  }
  return { assignments, artist, album };
}

const albumTitleOf = async (db: D1Database, track: TrackRow) =>
  (await db.prepare(`SELECT "title" FROM "albums" WHERE "id" = ?`).bind(track.album_id).first<string>("title"))!;

// user.albums.find_or_create_by!(title:, artist:).
async function namedAlbum(
  c: Context<SignedIn>,
  value: Scalar,
  artist: FoundArtist | NewArtist,
): Promise<Owned | NewAlbum> {
  const title = castText(value)!;
  if (isNew(artist)) return { title };
  const found = await c.env.DB.prepare(
    `SELECT "albums"."id", "albums"."user_id" FROM "albums" WHERE "albums"."user_id" = ? AND "albums"."title" = ? AND "albums"."artist_id" = ? LIMIT 1`,
  )
    .bind(c.get("user").id, title, artist.id)
    .first<Owned>();
  return found ?? { title };
}

const makeAlbum = (
  c: Context<SignedIn>,
  album: Owned | NewAlbum | null,
  artist: FoundArtist | NewArtist | null,
  now: string,
) =>
  album && "title" in album
    ? [
        c.env.DB.prepare(
          `INSERT INTO "albums" ("title", "artist_id", "created_at", "updated_at", "user_id") VALUES (?, ${artistIdSql(c, artist)}, ?, ?, ?)`,
        ).bind(album.title, now, now, c.get("user").id),
      ]
    : [];

const albumIdSql = (c: Context<SignedIn>, album: NewAlbum, artist: FoundArtist | NewArtist) =>
  `(SELECT "id" FROM "albums" WHERE "user_id" = ${literal(c.get("user").id)} AND "title" = ${literal(album.title)} AND "artist_id" = ${artistIdSql(c, artist)})`;

// TrackUpdate's plain attributes, saved after the retag.
function plainAssignments(attributes: Attributes): Record<string, Assignment> {
  const assignments: Record<string, Assignment> = {};
  for (const column of ["track_number", "disc_number"])
    if (attributes[column] !== undefined) assignments[column] = { value: castInteger(attributes[column]) };
  for (const column of ["lyrics", "language", "content_rating"])
    if (attributes[column] !== undefined) assignments[column] = { value: castText(attributes[column]) };
  return assignments;
}
