import type { Context } from "hono";
import { railsTimestamp } from "../lib/rails-time";
import { decode64 } from "../lib/ruby";
import { attachedBlob } from "../storage/attachments";
import { verifiedBlobId } from "../storage/blob-redirect";
import { putObject } from "../storage/bucket";
import { AttachFailed, findAttachingBlob, identifying } from "../storage/identify";
import { attachBlob, attachToNewest, newBlob } from "../storage/uploads";
import { castText, storedFloat } from "../rest/active-model";
import type { SignedIn } from "../rest/authentication";
import { destroyTracks } from "../rest/cascade";
import { present, RailsCrash, railsParams, type ParamHash, type ParamValue } from "../rest/rails-params";
import { json } from "../rest/respond";
import type { TrackRow } from "../rest/serializers";
import {
  EXTENSION,
  formatOf,
  resolveArtistAlbum,
  saveTrack,
  text,
  toFloat,
  toInteger,
  type FiledTrack,
} from "../rest/track-uploads";

// API::Import::TracksController#create (bin/import_music, Rails' rake library:push): a track from a direct upload, with the
// details the pusher read from the file's tags, or from a file sent in the request. A track the user
// already has, with audio, comes back as it is.
//
// Rails reads an uploaded file's tags (MetadataExtractor), which the Worker leaves to the Mac (Phase 4),
// so a file sent here is filed untagged, as Rails files one it can't read. Rails also uploads it after
// saving the track, so when storage refuses it, Rails answers 500 with the track saved and no file; the
// Worker uploads first and files nothing.
export async function importTrack(c: Context<SignedIn>): Promise<Response> {
  const params = await railsParams(c);
  if (present(params.signed_blob_id)) return fromDirectUpload(c, params);
  if (present(params.audio_file)) return fromUpload(c, params.audio_file!);
  return json({ error: "audio_file or signed_blob_id is required" }, 422);
}

export interface Metadata {
  title: string | null;
  artist: string | null;
  album: string | null;
  year: number | null;
  genre: string | null;
  trackNumber: number | null;
  discNumber: number | null;
  duration: number | null;
  bitrate: number | null;
  cover: { bytes: Uint8Array; type: string } | null;
}

const UNTAGGED: Metadata = {
  title: null,
  artist: null,
  album: null,
  year: null,
  genre: null,
  trackNumber: null,
  discNumber: null,
  duration: null,
  bitrate: null,
  cover: null,
};

async function fromDirectUpload(c: Context<SignedIn>, params: ParamHash): Promise<Response> {
  const signed = params.signed_blob_id;
  const id = typeof signed === "string" ? await verifiedBlobId(c.env, signed) : null;
  if (id === null) throw new RailsCrash("ActiveSupport::MessageVerifier::InvalidSignature");
  const blob = await findAttachingBlob(c.env.DB, id);

  const metadata: Metadata = {
    title: text(params.title),
    artist: text(params.artist),
    album: text(params.album),
    year: toInteger(params.year),
    genre: text(params.genre),
    trackNumber: toInteger(params.track_number),
    discNumber: toInteger(params.disc_number),
    duration: toFloat(params.duration),
    bitrate: toInteger(params.bitrate),
    cover: coverOf(params),
  };
  return createTrack(c, metadata, {
    fileFormat: text(params.file_format),
    fileSize: blob.byte_size,
    fallbackTitle: blob.filename.replace(EXTENSION, ""),
    attach: async () => {
      const identified = await identifying(c.env, c.env.DB, blob);
      return (now) => [
        attachToNewest(c.env.DB, blob.id, { type: "Track", name: "audio_file" }, now),
        ...(identified ? [identified] : []),
      ];
    },
  });
}

async function fromUpload(c: Context<SignedIn>, value: ParamValue): Promise<Response> {
  if (!(value instanceof File)) throw new RailsCrash("undefined method 'original_filename'");
  const bytes = new Uint8Array(await value.arrayBuffer());
  const blob = newBlob(value, bytes);
  return createTrack(c, UNTAGGED, {
    fileFormat: formatOf(blob.filename),
    fileSize: bytes.length,
    fallbackTitle: blob.filename.replace(EXTENSION, ""),
    upload: () => putObject(c.env, blob.key, bytes, blob.content_type, blob.checksum),
    attach: () => Promise.resolve((now) => attachBlob(c.env.DB, blob, { type: "Track", name: "audio_file" }, now)),
    tags: { given: {}, cover: true },
  });
}

// Base64.decode64 of cover_art, when it and its type are both present.
function coverOf(params: ParamHash): Metadata["cover"] {
  if (!present(params.cover_art) || !present(params.cover_art_mime_type)) return null;
  if (typeof params.cover_art !== "string") throw new RailsCrash("undefined method 'unpack1'");
  return { bytes: decode64(params.cover_art), type: text(params.cover_art_mime_type)! };
}

interface TrackFile {
  fileFormat: string | null;
  fileSize: number;
  fallbackTitle: string;
  upload?: FiledTrack["upload"];
  // track.audio_file.attach, which may read the file (identify) and fail.
  attach: () => Promise<FiledTrack["attachment"]>;
  tags?: FiledTrack["tags"];
}

// create_track: the artist and album (ArtistAlbumResolver), the album's cover, then the user's track with
// that title, album, artist and number: kept when it has audio, else replaced.
async function createTrack(c: Context<SignedIn>, metadata: Metadata, file: TrackFile): Promise<Response> {
  const artist = metadata.artist ?? "Unknown Artist";
  const album = metadata.album ?? "Unknown Album";
  const owner = await resolveArtistAlbum(c, {
    artistName: artist,
    albumTitle: album,
    year: metadata.year,
    genre: metadata.genre,
  });
  if (metadata.cover) await giveCover(c, owner.albumId, metadata.cover);

  const title = metadata.title ?? file.fallbackTitle;
  const db = c.env.DB;
  const existing = await db
    .prepare(
      `SELECT * FROM "tracks" WHERE "user_id" = ? AND "title" = ? AND "album_id" = ? AND "artist_id" = ? AND "track_number" IS ? LIMIT 1`,
    )
    .bind(c.get("user").id, title, owner.albumId, owner.artistId, metadata.trackNumber)
    .first<TrackRow>();
  if (existing && (await attachedBlob(db, "Track", existing.id, "audio_file")))
    return json({ id: existing.id, title: existing.title, artist, album, created: false });
  if (existing) await db.batch(destroyTracks(db, String(existing.id)));

  let attachment: FiledTrack["attachment"];
  try {
    attachment = await file.attach();
  } catch (error) {
    if (error instanceof AttachFailed) return json({ error: `Upload failed: ${error.message}` }, 503);
    throw error;
  }
  const saved = await saveTrack(c, {
    title,
    ...owner,
    columns: {
      track_number: metadata.trackNumber,
      disc_number: metadata.discNumber ?? 1,
      duration: storedFloat(metadata.duration),
      bitrate: metadata.bitrate,
      file_format: file.fileFormat,
      file_size: file.fileSize,
    },
    upload: file.upload,
    attachment,
    tags: file.tags,
  });
  if (Array.isArray(saved)) return json({ error: saved.join(", ") }, 422);
  return json({ id: saved.id, title: saved.title, artist, album, created: true }, 201);
}

// CoverArtAttachJob, which Rails runs after the request: the album's cover, named cover.jpg, unless it
// has one. The Worker attaches it in the request; when storage refuses the image, the track still files,
// as it does in Rails when the job fails.
export async function giveCover(c: Context<SignedIn>, albumId: number, cover: NonNullable<Metadata["cover"]>) {
  const db = c.env.DB;
  if (await attachedBlob(db, "Album", albumId, "cover_image")) return;
  const blob = newBlob(new File([cover.bytes], "cover.jpg"), cover.bytes, castText(cover.type));
  try {
    await putObject(c.env, blob.key, cover.bytes, blob.content_type, blob.checksum);
  } catch {
    return;
  }
  const now = railsTimestamp(new Date());
  await db.batch([
    ...attachBlob(db, blob, { type: "Album", id: albumId, name: "cover_image" }, now),
    db.prepare(`UPDATE "albums" SET "updated_at" = ? WHERE "id" = ?`).bind(now, albumId),
  ]);
}
