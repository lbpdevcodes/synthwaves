import type { Context } from "hono";
import { railsTimestamp } from "../lib/rails-time";
import { basename, decode64, presence } from "../lib/ruby";
import { castText } from "../rest/active-model";
import type { SignedIn } from "../rest/authentication";
import { paramToS, railsParams, scalarParam } from "../rest/rails-params";
import { subtitleName } from "../videos/subtitle-filename";
import { toWebVtt, Unreadable } from "../videos/subtitle-text";
import { json } from "../rest/respond";

// POST /api/import/videos/:video_id/subtitles (SubtitleImport): one SRT or WebVTT file, in base64, filed
// as WebVTT under a label read from its name, numbered when the video already has that label.
export async function importSubtitle(c: Context<SignedIn>): Promise<Response> {
  const db = c.env.DB;
  const params = await railsParams(c);
  const video = await db
    .prepare(`SELECT "id" FROM "videos" WHERE "user_id" = ? AND "id" = ? LIMIT 1`)
    .bind(c.get("user").id, c.req.param("video_id"))
    .first<{ id: number }>();
  if (!video) return json({ error: "Not found" }, 404);

  const data = decode64(paramToS(params.content_base64));
  if (data.every((byte) => [9, 10, 11, 12, 13, 32].includes(byte))) {
    return json({ error: "Choose a subtitle file (.srt or .vtt)" }, 422);
  }
  const filename = paramToS(params.filename);
  let vtt: string;
  try {
    vtt = toWebVtt(data);
  } catch (error) {
    if (error instanceof Unreadable) return json({ error: `${filename}: ${error.message}` }, 422);
    throw error;
  }

  const name = subtitleName(filename, await videoBasename(db, video.id));
  const label = await uniqueLabel(db, video.id, presence(castText(scalarParam(params.label))) ?? name.label);
  const now = railsTimestamp(new Date());
  const subtitle = (await db
    .prepare(
      `INSERT INTO "video_subtitles" ("video_id", "label", "language", "kind", "vtt", "created_at", "updated_at")
       VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING "id"`,
    )
    .bind(video.id, label, name.language, name.kind, vtt, now, now)
    .first<number>("id"))!;
  return json({ id: subtitle, label, language: name.language, kind: name.kind }, 201);
}

async function videoBasename(db: D1Database, videoId: number): Promise<string | null> {
  const filename = await db
    .prepare(
      `SELECT "b"."filename" FROM "active_storage_attachments" "a" JOIN "active_storage_blobs" "b" ON "b"."id" = "a"."blob_id"
       WHERE "a"."record_type" = 'Video' AND "a"."record_id" = ? AND "a"."name" = 'file' LIMIT 1`,
    )
    .bind(videoId)
    .first<string>("filename");
  return filename === null ? null : basename(filename);
}

// "English", then "English 2", "English 3"… for a label the video already has.
async function uniqueLabel(db: D1Database, videoId: number, wanted: string): Promise<string> {
  const { results } = await db
    .prepare(`SELECT "label" FROM "video_subtitles" WHERE "video_id" = ?`)
    .bind(videoId)
    .all<{ label: string }>();
  const taken = new Set(results.map((row) => row.label));
  if (!taken.has(wanted)) return wanted;
  for (let n = 2; ; n++) if (!taken.has(`${wanted} ${n}`)) return `${wanted} ${n}`;
}
