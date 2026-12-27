import type { Context } from "hono";
import { giveCover, type Metadata } from "../import/tracks";
import { railsTimestamp } from "../lib/rails-time";
import { decode64 } from "../lib/ruby";
import { castText, storedFloat } from "../rest/active-model";
import type { SignedIn } from "../rest/authentication";
import { json } from "../rest/respond";
import { reindexTracks } from "../rest/search-index";
import { findOrCreateArtist, resolveArtistAlbum } from "../rest/track-uploads";
import { verifiedBlobId } from "../storage/blob-redirect";
import { AttachFailed, findAttachingBlob, identifying } from "../storage/identify";
import { recordOrphans } from "../storage/purges";
import { queueWork, type TagWork } from "./queue";

export interface Work {
  id: number;
  record_id: number;
  details: string | null;
}

// MetadataExtractor's fields, as the Mac worker reports them, with the picture as the import API sends
// it (cover_art in base64, cover_art_mime_type).
type Tags = Omit<Metadata, "trackNumber" | "discNumber"> & { track_number: number | null; disc_number: number | null };

// What the upload's request would have done with the tags it read (create_from_upload, create_track,
// UploadTrack): the artist and album they name (ArtistAlbumResolver), the title, numbers, duration and
// bitrate, and the album's cover when the upload asked (CoverArtAttachJob). What the client gave wins.
export async function applyTags(c: Context<SignedIn>, work: Work, result: Record<string, unknown>) {
  const { given, cover } = JSON.parse(work.details ?? "null") as TagWork;
  const tags = tagsIn(result);
  const text = (name: string) => (typeof given[name] === "string" ? (given[name] as string) : null);
  const number = (name: string) => (typeof given[name] === "number" ? (given[name] as number) : null);
  const owner = await resolveArtistAlbum(c, {
    artistName: text("artist_name") ?? tags.artist,
    albumTitle: text("album_title") ?? tags.album,
    year: number("year") ?? tags.year,
    genre: text("genre") ?? tags.genre,
  });
  if (cover && tags.cover) await giveCover(c, owner.albumId, tags.cover);
  await finish(c, work, [
    track(c, work, {
      sql: `"title" = coalesce(?, "title"), "artist_id" = ?, "album_id" = ?, "track_number" = ?, "disc_number" = ?, "duration" = ?, "bitrate" = ?`,
      values: [
        text("title") ?? tags.title,
        owner.artistId,
        owner.albumId,
        number("track_number") ?? tags.track_number,
        number("disc_number") ?? tags.disc_number ?? 1,
        storedFloat(tags.duration),
        tags.bitrate,
      ],
    }),
    reindexTracks(c.env.DB, `"tracks"."id" = ${work.record_id}`),
  ]);
  return json({ done: true });
}

// AudioConversionJob after ffmpeg: the MP3 attached in place of the source (whose blob waits for the
// purge sweep), the MP3's tags over the track's own, its size and format, update_album_metadata, and
// then its loudness.
export async function applyConversion(c: Context<SignedIn>, work: Work, result: Record<string, unknown>) {
  const db = c.env.DB;
  const mp3 = await signedBlob(c, result.signed_blob_id);
  if (mp3 instanceof Response) return mp3;
  if (mp3 === null) return json({ error: "signed_blob_id is invalid" }, 422);
  const tags = tagsIn(result);
  await finish(c, work, [
    ...replaceAttachment(db, { type: "Track", id: work.record_id, name: "audio_file" }, mp3),
    track(c, work, {
      sql: `"title" = coalesce(?, "title"), "track_number" = coalesce(?, "track_number"), "disc_number" = coalesce(?, "disc_number"), "bitrate" = coalesce(?, "bitrate"), "file_format" = 'mp3', "file_size" = ?, "duration" = coalesce(?, "duration")`,
      values: [
        tags.title,
        tags.track_number,
        tags.disc_number,
        tags.bitrate,
        mp3.blob.byte_size,
        storedFloat(tags.duration),
      ],
    }),
    ...(await albumMetadata(c, work, tags)),
    reindexTracks(db, `"tracks"."id" = ${work.record_id}`),
    queueWork(db, "loudness", { type: "Track", idSql: String(work.record_id) }),
  ]);
  if (tags.cover) await giveCover(c, (await albumOf(c, work)).album_id, tags.cover);
  return json({ done: true });
}

// A blob a direct upload made, by its signed id, and the UPDATE that identifies it (attach's identify):
// null when the id is missing or forged, a 503 when storage can't give its first bytes.
export async function signedBlob(c: Context<SignedIn>, signed: unknown) {
  const id = typeof signed === "string" ? await verifiedBlobId(c.env, signed) : null;
  if (id === null) return null;
  const blob = await findAttachingBlob(c.env.DB, id);
  try {
    return { blob, identified: await identifying(c.env, c.env.DB, blob) };
  } catch (error) {
    if (error instanceof AttachFailed) return json({ error: `Upload failed: ${error.message}` }, 503);
    throw error;
  }
}

// has_one_attached's attach over an attached file: the old attachment goes, its blob recorded for the
// purge sweep, and the new blob takes its place.
export function replaceAttachment(
  db: D1Database,
  record: { type: "Track" | "Video"; id: number; name: string },
  upload: { blob: { id: number }; identified: D1PreparedStatement | null },
): D1PreparedStatement[] {
  const old = `SELECT "id" FROM "active_storage_attachments" WHERE "record_type" = '${record.type}' AND "name" = '${record.name}' AND "record_id" = ${record.id}`;
  return [
    recordOrphans(db, old),
    db.prepare(`DELETE FROM "active_storage_attachments" WHERE "id" IN (${old})`),
    db
      .prepare(
        `INSERT INTO "active_storage_attachments" ("name", "record_type", "record_id", "blob_id", "created_at") VALUES (?, ?, ?, ?, ?)`,
      )
      .bind(record.name, record.type, record.id, upload.blob.id, railsTimestamp(new Date())),
    ...(upload.identified ? [upload.identified] : []),
  ];
}

// update_album_metadata: an Unknown Artist track gets the tags' artist (the track only); an Unknown
// Album or YouTube Singles album takes the tags' title, unless the artist already has an album by that
// title (where Rails' update! raises after the MP3 is attached, and loudness is never measured).
const RENAMED_ALBUMS = ["Unknown Album", "YouTube Singles"];

async function albumMetadata(c: Context<SignedIn>, work: Work, tags: Tags): Promise<D1PreparedStatement[]> {
  const db = c.env.DB;
  const current = await albumOf(c, work);
  const statements: D1PreparedStatement[] = [];
  if (tags.artist && current.artist === "Unknown Artist") {
    const artistId = await findOrCreateArtist(c, tags.artist);
    statements.push(track(c, work, { sql: `"artist_id" = ?`, values: [artistId] }));
  }
  if (tags.album && RENAMED_ALBUMS.includes(current.album)) {
    statements.push(
      db
        .prepare(
          `UPDATE "albums" SET "title" = ?1, "updated_at" = ?2 WHERE "id" = ?3 AND NOT EXISTS (SELECT 1 FROM "albums" "taken" WHERE "taken"."artist_id" = "albums"."artist_id" AND "taken"."title" = ?1 AND "taken"."id" <> ?3)`,
        )
        .bind(tags.album, railsTimestamp(new Date()), current.album_id),
    );
  }
  return statements;
}

const albumOf = async (c: Context<SignedIn>, work: Work) =>
  (await c.env.DB.prepare(
    `SELECT "tracks"."album_id", "albums"."title" AS "album", "artists"."name" AS "artist" FROM "tracks"
     JOIN "albums" ON "albums"."id" = "tracks"."album_id" JOIN "artists" ON "artists"."id" = "tracks"."artist_id"
     WHERE "tracks"."id" = ?`,
  )
    .bind(work.record_id)
    .first<{ album_id: number; album: string; artist: string }>())!;

const track = (c: Context<SignedIn>, work: Work, set: { sql: string; values: unknown[] }) =>
  c.env.DB.prepare(`UPDATE "tracks" SET ${set.sql}, "updated_at" = ? WHERE "id" = ?`).bind(
    ...set.values,
    railsTimestamp(new Date()),
    work.record_id,
  );

// The result's writes and the work's end, in one batch.
export const finish = (c: Context<SignedIn>, work: Work, statements: D1PreparedStatement[]) =>
  c.env.DB.batch([...statements, c.env.DB.prepare(`DELETE FROM "pending_work" WHERE "id" = ?`).bind(work.id)]);

function tagsIn(result: Record<string, unknown>): Tags {
  const text = (name: string) => {
    const value = result[name];
    return typeof value === "string" && value.trim() !== "" ? value : null;
  };
  const number = (name: string) => {
    const value = result[name];
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  };
  const whole = (name: string) => {
    const value = number(name);
    return value === null ? null : Math.round(value);
  };
  const picture = text("cover_art");
  const type = text("cover_art_mime_type");
  return {
    title: text("title"),
    artist: text("artist"),
    album: text("album"),
    year: whole("year"),
    genre: text("genre"),
    track_number: whole("track_number"),
    disc_number: whole("disc_number"),
    duration: number("duration"),
    bitrate: whole("bitrate"),
    cover: picture && type ? { bytes: decode64(picture), type: castText(type)! } : null,
  };
}
