import type { Context } from "hono";
import { railsTimestamp } from "../lib/rails-time";
import { castFloat, castInteger, castText } from "../rest/active-model";
import type { SignedIn } from "../rest/authentication";
import { json } from "../rest/respond";
import { finish, replaceAttachment, signedBlob, type Work } from "./results";

// VideoConversionJob after ffmpeg: the MP4 in place of the source when it converted (the source's blob
// waits for the purge sweep), the thumbnail, then ready, with what ffprobe read in the file it keeps,
// else the video's own details. Its size is the kept file's.
export async function applyVideoConversion(c: Context<SignedIn>, work: Work, result: Record<string, unknown>) {
  const db = c.env.DB;
  const mp4 = result.signed_blob_id === undefined ? null : await signedBlob(c, result.signed_blob_id);
  if (mp4 instanceof Response) return mp4;
  if (mp4 === null && result.signed_blob_id !== undefined) return json({ error: "signed_blob_id is invalid" }, 422);
  const thumbnail = await signedBlob(c, result.thumbnail_signed_blob_id);
  if (thumbnail instanceof Response) return thumbnail;
  const details = (typeof result.details === "object" && result.details !== null ? result.details : {}) as Record<
    string,
    unknown
  >;
  const video = { type: "Video" as const, id: work.record_id };
  const keptSize = `(SELECT "b"."byte_size" FROM "active_storage_attachments" "a" JOIN "active_storage_blobs" "b" ON "b"."id" = "a"."blob_id" WHERE "a"."record_type" = 'Video' AND "a"."name" = 'file' AND "a"."record_id" = "videos"."id" ORDER BY "a"."id" LIMIT 1)`;
  await finish(c, work, [
    ...(mp4 ? replaceAttachment(db, { ...video, name: "file" }, mp4) : []),
    ...(thumbnail ? replaceAttachment(db, { ...video, name: "thumbnail" }, thumbnail) : []),
    db
      .prepare(
        `UPDATE "videos" SET "status" = 'ready', "duration" = coalesce(?, "duration"), "width" = coalesce(?, "width"),
         "height" = coalesce(?, "height"), "video_codec" = coalesce(?, "video_codec"), "audio_codec" = coalesce(?, "audio_codec"),
         "bitrate" = coalesce(?, "bitrate"), "audio_channels" = coalesce(?, "audio_channels"),
         "file_format" = ${mp4 ? `'mp4'` : `"file_format"`}, "file_size" = ${keptSize}, "updated_at" = ? WHERE "id" = ?`,
      )
      .bind(
        castFloat(scalar(details.duration)),
        castInteger(scalar(details.width)),
        castInteger(scalar(details.height)),
        castText(scalar(details.video_codec)),
        castText(scalar(details.audio_codec)),
        castInteger(scalar(details.bitrate)),
        castInteger(scalar(details.audio_channels)),
        railsTimestamp(new Date()),
        work.record_id,
      ),
  ]);
  return json({ done: true });
}

// The job's rescue: the video failed, with the error, until a later try converts it.
export const videoFailed = (db: D1Database, videoId: number, error: string | null) =>
  db
    .prepare(`UPDATE "videos" SET "status" = 'failed', "error_message" = ?, "updated_at" = ? WHERE "id" = ?`)
    .bind(error, railsTimestamp(new Date()), videoId);

const scalar = (value: unknown) =>
  typeof value === "string" || typeof value === "number" || typeof value === "boolean" ? value : null;
