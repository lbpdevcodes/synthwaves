import type { Context } from "hono";
import { railsTimestamp } from "../lib/rails-time";
import { blank, toF, toI } from "../lib/ruby";
import { attachedBlob } from "../storage/attachments";
import { verifiedBlobId } from "../storage/blob-redirect";
import { putObject } from "../storage/bucket";
import { AttachFailed, findAttachingBlob, identifying } from "../storage/identify";
import { attachBlob, attachToNewest, newBlob } from "../storage/uploads";
import { castText, storedFloat } from "./active-model";
import type { SignedIn } from "./authentication";
import { isHash, RailsCrash, present, railsParams, type ParamHash, type ParamValue } from "./rails-params";
import { findOwned } from "./records";
import { json } from "./respond";
import { reindexTracks } from "./search-index";
import type { TrackRow } from "./serializers";
import { fullTrack } from "./tracks";
import { newTrackWork, queueWork, type TagWork } from "../work/queue";

// What Rails does in the request or enqueues, the Worker leaves for the Mac worker (src/work): reading
// an upload's tags (MetadataExtractor: title, artist, album, year, genre, numbers, duration, bitrate),
// then AudioConversionJob or LoudnessAnalysisJob. Until the tags are read, a track is filed as Rails
// files a file with no tags.

// TracksController#create_from_upload: the file titled by its name, under the user's "Unknown Artist"
// and "Unknown Album", made when missing (ArtistAlbumResolver), even when the track then fails.
export async function createFromUpload(c: Context<SignedIn>, value: ParamValue): Promise<Response> {
  if (!(value instanceof File)) throw new RailsCrash("undefined method 'original_filename'");
  const bytes = new Uint8Array(await value.arrayBuffer());
  const blob = newBlob(value, bytes);
  const owner = await resolveArtistAlbum(c, {});
  return fileTrack(c, {
    title: blob.filename.replace(EXTENSION, ""),
    ...owner,
    columns: { track_number: null, disc_number: 1, file_format: formatOf(blob.filename), file_size: bytes.length },
    upload: () => putObject(c.env, blob.key, bytes, blob.content_type, blob.checksum),
    attachment: (now) => attachBlob(c.env.DB, blob, { type: "Track", name: "audio_file" }, now),
    tags: { given: {}, cover: false },
  });
}

// TracksController#create_from_direct_upload: a blob this Worker signed, attached as it is, and the
// track's details from the params, each cast with Ruby's to_i or to_f.
export async function createFromSignedBlob(c: Context<SignedIn>, params: ParamHash): Promise<Response> {
  const signed = params.signed_blob_id;
  const id = typeof signed === "string" ? await verifiedBlobId(c.env, signed) : null;
  if (id === null) throw new RailsCrash("ActiveSupport::MessageVerifier::InvalidSignature");
  const blob = await findAttachingBlob(c.env.DB, id);

  const owner = await resolveArtistAlbum(c, {
    artistName: text(params.artist_name),
    albumTitle: text(params.album_title),
    year: toInteger(params.year),
    genre: text(params.genre),
  });
  const discNumber = toInteger(params.disc_number);
  // track.audio_file.attach(blob), rescued as a 503, before the track validates.
  let identified: D1PreparedStatement | null;
  try {
    identified = await identifying(c.env, c.env.DB, blob);
  } catch (error) {
    if (error instanceof AttachFailed) return json({ error: `Upload failed: ${error.message}` }, 503);
    throw error;
  }
  return fileTrack(c, {
    title: text(params.title) ?? blob.filename.replace(EXTENSION, ""),
    ...owner,
    columns: {
      track_number: toInteger(params.track_number),
      disc_number: discNumber ?? 1,
      duration: storedFloat(toFloat(params.duration)),
      bitrate: toInteger(params.bitrate),
      file_format: text(params.file_format),
      file_size: blob.byte_size,
    },
    attachment: (now) => [
      attachToNewest(c.env.DB, blob.id, { type: "Track", name: "audio_file" }, now),
      ...(identified ? [identified] : []),
    ],
  });
}

// TracksController#audio: the user's track (404), a file (422 when blank), and, unless the track has
// audio already, the file stored and attached and the download marked done with its format and size
// (TrackAudioAttachmentService). The type comes from the file's bytes and name, never the client.
export async function attachAudio(c: Context<SignedIn>): Promise<Response> {
  const params = await railsParams(c);
  const track = await findOwned<TrackRow>(c, "tracks");
  if (!track) return json({ error: "Not found" }, 404);
  const value = params.audio_file;
  if (!present(value)) return json({ error: "audio_file is required" }, 422);

  if (!(await attachedBlob(c.env.DB, "Track", track.id, "audio_file"))) {
    if (!(value instanceof File)) throw new RailsCrash("undefined method 'tempfile'");
    const bytes = new Uint8Array(await value.arrayBuffer());
    const blob = newBlob(value, bytes, null);
    await putObject(c.env, blob.key, bytes, blob.content_type, blob.checksum);
    const now = railsTimestamp(new Date());
    await c.env.DB.batch([
      ...attachBlob(c.env.DB, blob, { type: "Track", id: track.id, name: "audio_file" }, now),
      c.env.DB.prepare(
        `UPDATE "tracks" SET "download_status" = 'completed', "download_error" = NULL, "file_format" = ?, "file_size" = ?, "updated_at" = ? WHERE "tracks"."id" = ?`,
      ).bind(formatOf(blob.filename), bytes.length, now, track.id),
      queueWork(c.env.DB, "audio_details", { type: "Track", idSql: String(Number(track.id)) }),
    ]);
  }
  return json(await fullTrack(c.env.DB, (await findOwned<TrackRow>(c, "tracks", track.id))!));
}

export interface FiledTrack {
  title: string;
  artistId: number;
  albumId: number;
  columns: Record<string, string | number | null>;
  upload?: () => Promise<void>;
  attachment: (now: string) => D1PreparedStatement[];
  // An upload whose tags the Worker didn't read: the Mac worker reads them later.
  tags?: TagWork;
}

async function fileTrack(c: Context<SignedIn>, track: FiledTrack): Promise<Response> {
  const saved = await saveTrack(c, track);
  return Array.isArray(saved) ? json({ errors: saved }, 422) : json(await fullTrack(c.env.DB, saved), 201);
}

// Track.new(...).save: the title must be present, or the messages come back; then the file goes up, and
// the track, its attachment and its search entry go in one batch.
export async function saveTrack(c: Context<SignedIn>, track: FiledTrack): Promise<TrackRow | string[]> {
  if (blank(track.title)) return ["Title can't be blank"];
  await track.upload?.();
  const now = railsTimestamp(new Date());
  const columns = {
    title: track.title,
    user_id: c.get("user").id,
    artist_id: track.artistId,
    album_id: track.albumId,
    ...track.columns,
    created_at: now,
    updated_at: now,
  };
  const names = Object.keys(columns);
  const db = c.env.DB;
  const [made] = await db.batch([
    db
      .prepare(
        `INSERT INTO "tracks" (${names.map((name) => `"${name}"`).join(", ")}) VALUES (${names.map(() => "?").join(", ")}) RETURNING *`,
      )
      .bind(...Object.values(columns)),
    ...track.attachment(now),
    reindexTracks(db, `"tracks"."id" = (SELECT max("id") FROM "tracks")`),
    ...newTrackWork(db, `(SELECT max("id") FROM "tracks")`, track.columns.file_format, track.tags),
  ]);
  return (made!.results as TrackRow[])[0]!;
}

export interface Resolving {
  artistName?: string | null;
  albumTitle?: string | null;
  year?: number | null;
  genre?: string | null;
}

// ArtistAlbumResolver: the user's artist with that very name, else a new one ("Unknown Artist" when
// none is given); then the user's album with that title under it, else a new one with the year and
// genre. Each is saved at once, and a blank name fails as RecordInvalid does.
export async function resolveArtistAlbum(c: Context<SignedIn>, wanted: Resolving) {
  const db = c.env.DB;
  const user = c.get("user").id;
  const now = railsTimestamp(new Date());
  const artistId = await findOrCreateArtist(c, wanted.artistName ?? "Unknown Artist");
  const title = wanted.albumTitle ?? "Unknown Album";
  const albumId =
    (await db
      .prepare(`SELECT "id" FROM "albums" WHERE "user_id" = ? AND "title" = ? AND "artist_id" = ? LIMIT 1`)
      .bind(user, title, artistId)
      .first<number>("id")) ??
    (await created(
      db
        .prepare(
          `INSERT INTO "albums" ("title", "artist_id", "user_id", "year", "genre", "created_at", "updated_at") VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING "id"`,
        )
        .bind(title, artistId, user, wanted.year ?? null, wanted.genre ?? null, now, now),
      title,
      "Title can't be blank",
    ));
  return { artistId, albumId };
}

// user.artists.find_or_create_by!(name:): the user's artist with that very name, else a new one.
export async function findOrCreateArtist(c: Context<SignedIn>, name: string): Promise<number> {
  const db = c.env.DB;
  const user = c.get("user").id;
  const now = railsTimestamp(new Date());
  return (
    (await db
      .prepare(`SELECT "id" FROM "artists" WHERE "user_id" = ? AND "name" = ? LIMIT 1`)
      .bind(user, name)
      .first<number>("id")) ??
    (await created(
      db
        .prepare(
          `INSERT INTO "artists" ("name", "user_id", "created_at", "updated_at") VALUES (?, ?, ?, ?) RETURNING "id"`,
        )
        .bind(name, user, now, now),
      name,
      "Name can't be blank",
    ))
  );
}

async function created(insert: D1PreparedStatement, required: string, error: string): Promise<number> {
  if (blank(required)) throw new RailsCrash(`Validation failed: ${error}`, 422);
  return (await insert.first<number>("id"))!;
}

// The last extension of a file name (/\.\w+$/), and the format it names.
export const EXTENSION = /\.\w+$/;
export const formatOf = (filename: string) => EXTENSION.exec(filename)?.[0].replaceAll(".", "") ?? null;

// `params[:x] || default`: nil and false give way. A list or hash has no place here, and Rails would
// store its inspect text; it crashes instead.
export function text(value: ParamValue | undefined): string | null {
  if (value === undefined || value === null || value === false) return null;
  if (Array.isArray(value) || isHash(value)) throw new RailsCrash("a list or hash where a name belongs");
  return castText(value);
}

// `params[:x]&.to_i` and `&.to_f`: nil stays nil, a number is truncated or kept, a string is read as
// Ruby reads it, and anything else has no such method.
export function toInteger(value: ParamValue | undefined): number | null {
  const number = toFloatOrText(value, "to_i");
  return number === null ? null : typeof number === "string" ? toI(number) : Math.trunc(number);
}

export function toFloat(value: ParamValue | undefined): number | null {
  const number = toFloatOrText(value, "to_f");
  return number === null || typeof number === "number" ? number : toF(number);
}

function toFloatOrText(value: ParamValue | undefined, method: string): number | string | null {
  if (value === undefined || value === null) return null;
  if (typeof value === "number" || typeof value === "string") return value;
  throw new RailsCrash(`undefined method '${method}'`);
}
