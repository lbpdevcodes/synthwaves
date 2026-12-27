import type { Context } from "hono";
import { railsTimestamp } from "../lib/rails-time";
import type { SignedIn } from "../rest/authentication";
import { json } from "../rest/respond";
import { fileUrl } from "../storage/files";
import { storedFloat } from "../rest/active-model";
import { applyConversion, applyTags, finish } from "./results";
import { applyVideoConversion, videoFailed } from "./video-results";
import { MAC_KINDS } from "./queue";

// The Mac worker's side of pending_work (scripts/process): what to do, each with an hour-long URL for its
// file; then each result, or a failure. Work that failed three times is no longer offered, and work whose
// record or file is gone is dropped.
const MAX_ATTEMPTS = 3;
const MAC_KIND_LIST = MAC_KINDS.map((kind) => `'${kind}'`).join(", ");
const LISTED = 50;
const LINK_LASTS = 60 * 60;

interface WorkRow {
  id: number;
  kind: string;
  record_type: "Track" | "Video";
  record_id: number;
  details: string | null;
  user_id: number | null;
  key: string | null;
  filename: string | null;
  content_type: string | null;
  byte_size: number | null;
}

// The record's owner, and its file: a track's audio or a video's file, the lowest blob of a has_one.
const WORK = `SELECT "w"."id", "w"."kind", "w"."record_type", "w"."record_id", "w"."details",
  coalesce("t"."user_id", "v"."user_id") AS "user_id", "b"."key", "b"."filename", "b"."content_type", "b"."byte_size"
  FROM "pending_work" "w"
  LEFT JOIN "tracks" "t" ON "w"."record_type" = 'Track' AND "t"."id" = "w"."record_id"
  LEFT JOIN "videos" "v" ON "w"."record_type" = 'Video' AND "v"."id" = "w"."record_id"
  LEFT JOIN "active_storage_blobs" "b" ON "b"."id" = (SELECT "a"."blob_id" FROM "active_storage_attachments" "a"
    WHERE "a"."record_type" = "w"."record_type" AND "a"."record_id" = "w"."record_id"
    AND "a"."name" = CASE "w"."record_type" WHEN 'Track' THEN 'audio_file' ELSE 'file' END ORDER BY "a"."blob_id" LIMIT 1)`;

export async function listWork(c: Context<SignedIn>): Promise<Response> {
  const db = c.env.DB;
  const { results } = await db
    .prepare(`${WORK} WHERE "w"."kind" IN (${MAC_KIND_LIST}) AND "w"."attempts" < ${MAX_ATTEMPTS} ORDER BY "w"."id"`)
    .all<WorkRow>();
  const gone = results.filter((row) => row.user_id === null || row.key === null).map((row) => row.id);
  if (gone.length) await db.prepare(`DELETE FROM "pending_work" WHERE "id" IN (${gone.join(", ")})`).run();
  const mine = results.filter((row) => row.key !== null && row.user_id === c.get("user").id).slice(0, LISTED);
  const origin = new URL(c.req.url).origin;
  const work = await Promise.all(
    mine.map(async (row) => ({
      id: row.id,
      kind: row.kind,
      [row.record_type === "Track" ? "track_id" : "video_id"]: row.record_id,
      details: row.details === null ? null : JSON.parse(row.details),
      file: {
        url: await fileUrl(
          c.env,
          origin,
          { key: row.key!, filename: row.filename!, content_type: row.content_type },
          { expiresIn: LINK_LASTS },
        ),
        filename: row.filename,
        content_type: row.content_type,
        byte_size: row.byte_size,
      },
    })),
  );
  return json({ work });
}

export async function reportWork(c: Context<SignedIn>): Promise<Response> {
  const work = await ownWork(c);
  if (!work) return json({ error: "Not found" }, 404);
  const result = (await c.req.json()) as Record<string, unknown>;
  const number = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);
  switch (work.kind) {
    case "tags":
      return applyTags(c, work, result);
    case "convert_audio":
      return applyConversion(c, work, result);
    case "convert_video":
      return applyVideoConversion(c, work, result);
    case "loudness":
      // LoudnessAnalysisJob: the measurement and the gain toward -14 LUFS.
      await finish(c, work, [
        updateTrack(c, work, `"loudness_lufs" = ?, "loudness_gain_db" = ?`, [
          number(result.loudness_lufs),
          number(result.loudness_gain_db),
        ]),
      ]);
      return json({ done: true });
    case "audio_details":
      // TrackAudioAttachmentService: the file's duration and bitrate, else the track's own.
      await finish(c, work, [
        updateTrack(c, work, `"duration" = coalesce(?, "duration"), "bitrate" = coalesce(?, "bitrate")`, [
          storedFloat(number(result.duration)),
          number(result.bitrate) === null ? null : Math.round(number(result.bitrate)!),
        ]),
      ]);
      return json({ done: true });
    default:
      return json({ error: `${work.kind} results aren't taken yet` }, 422);
  }
}

const updateTrack = (c: Context<SignedIn>, work: WorkRow, set: string, values: unknown[]) =>
  c.env.DB.prepare(`UPDATE "tracks" SET ${set}, "updated_at" = ? WHERE "id" = ?`).bind(
    ...values,
    railsTimestamp(new Date()),
    work.record_id,
  );

export async function failWork(c: Context<SignedIn>): Promise<Response> {
  const work = await ownWork(c);
  if (!work) return json({ error: "Not found" }, 404);
  const { error } = (await c.req.json()) as { error?: unknown };
  const attempts = await c.env.DB.prepare(
    `UPDATE "pending_work" SET "attempts" = "attempts" + 1, "last_error" = ?, "updated_at" = ? WHERE "id" = ? RETURNING "attempts"`,
  )
    .bind(typeof error === "string" ? error : null, railsTimestamp(new Date()), work.id)
    .first<number>("attempts");
  if (work.kind === "convert_video")
    await videoFailed(c.env.DB, work.record_id, typeof error === "string" ? error : null).run();
  return json({ attempts });
}

async function ownWork(c: Context<SignedIn>): Promise<WorkRow | null> {
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id)) return null;
  const row = await c.env.DB.prepare(`${WORK} WHERE "w"."id" = ? AND "w"."kind" IN (${MAC_KIND_LIST})`)
    .bind(id)
    .first<WorkRow>();
  return row && row.user_id === c.get("user").id ? row : null;
}
