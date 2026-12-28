import type { Context } from "hono";
import { railsTimestamp } from "../lib/rails-time";
import { basename, downcase, extname, strip, toSentence } from "../lib/ruby";
import { castFloat, castInteger, castText } from "../rest/active-model";
import type { SignedIn } from "../rest/authentication";
import {
  isHash,
  paramToS,
  permitScalars,
  present,
  RailsCrash,
  railsParams,
  scalarParam,
  type ParamHash,
  type ParamValue,
  type Scalar,
} from "../rest/rails-params";
import { verifiedBlobId } from "../storage/blob-redirect";
import { findAttachingBlob, identifying, type AttachingBlob } from "../storage/identify";
import { attachToNewest } from "../storage/uploads";
import { conversionStrategy } from "../videos/conversion-strategy";
import { releaseYear, releaseYears } from "../videos/release-year";
import { json } from "../rest/respond";
import { queueWork } from "../work/queue";

class Refused extends Error {}

// POST /api/import/videos: what bin/import_video files once its upload is in storage. A video goes in
// processing, unless the client sent its details and thumbnail and nothing would convert it
// (PreparedVideo), when it goes in ready.
export async function importVideo(c: Context<SignedIn>): Promise<Response> {
  try {
    return await fileVideo(c, await railsParams(c));
  } catch (error) {
    if (error instanceof Refused) return json({ error: error.message }, 422);
    throw error;
  }
}

async function fileVideo(c: Context<SignedIn>, params: ParamHash): Promise<Response> {
  const db = c.env.DB;
  const user = c.get("user").id;
  const blob = await signedBlob(c, params.signed_blob_id);
  const thumbnail = present(params.thumbnail_signed_blob_id)
    ? await signedBlob(c, params.thumbnail_signed_blob_id)
    : null;
  const folder = present(params.folder_name) ? await findOrCreateFolder(db, user, paramToS(params.folder_name)) : null;

  const genres = genreNames(params.genres);
  const video = newVideo(params, blob, genres.animated);
  const errors = videoErrors(video);
  if (errors.length) throw new Refused(`Validation failed: ${errors.join(", ")}`);

  const now = railsTimestamp(new Date());
  const identifiedFile = await identifying(c.env, db, blob);
  const ready = thumbnail ? readyDetails(params.details) : null;
  const identifiedThumbnail = ready && thumbnail ? await identifying(c.env, db, thumbnail) : null;
  const row = { ...video, ...ready, user_id: user, folder_id: folder?.id ?? null, created_at: now, updated_at: now };
  const columns = Object.keys(row);
  const [inserted] = await db.batch([
    db
      .prepare(
        `INSERT INTO "videos" (${columns.map((column) => `"${column}"`).join(", ")}) VALUES (${columns.map(() => "?").join(", ")}) RETURNING "id"`,
      )
      .bind(...Object.values(row)),
    attachToNewest(db, blob.id, { type: "Video", name: "file" }, now),
    ...(identifiedFile ? [identifiedFile] : []),
    ...(ready && thumbnail ? [attachToNewest(db, thumbnail.id, { type: "Video", name: "thumbnail" }, now)] : []),
    ...(row.status === "processing"
      ? [queueWork(db, "convert_video", { type: "Video", idSql: `(SELECT max("id") FROM "videos")` })]
      : []),
    ...(identifiedThumbnail ? [identifiedThumbnail] : []),
    ...genres.names.flatMap((name) => tagStatements(db, name, user, now)),
  ]);
  const id = (inserted!.results[0] as { id: number }).id;
  return json({ id, title: video.title, folder: folder?.name ?? null, status: row.status }, 201);
}

async function signedBlob(c: Context<SignedIn>, signed: ParamValue | undefined): Promise<AttachingBlob> {
  const id = typeof signed === "string" ? await verifiedBlobId(c.env, signed) : null;
  if (id === null) throw new Refused("Invalid signed blob ID");
  return findAttachingBlob(c.env.DB, id);
}

// The attributes Video.new takes from the params, with Video::Defaults' type and year.
function newVideo(params: ParamHash, blob: AttachingBlob, animatedNamed: boolean) {
  const title = params.title === undefined || params.title === null ? basename(blob.filename) : paramToS(params.title);
  const episodeNumber = castInteger(scalarParam(params.episode_number));
  const year = castInteger(scalarParam(params.year));
  const found = releaseYear(blob.filename);
  const { first, last } = releaseYears();
  return {
    title,
    season_number: castInteger(scalarParam(params.season_number)),
    episode_number: episodeNumber,
    video_type: castText(scalarParam(params.video_type)) || (episodeNumber === null ? "movie" : "tv"),
    year: year ?? (found !== null && found >= first && found <= last ? found : null),
    animated: animatedNamed || castBoolean(scalarParam(params.animated)) ? 1 : 0,
    file_format: extname(blob.filename).slice(1),
    file_size: blob.byte_size,
    status: "processing",
  };
}

// Video's validations, in Rails' order: the type enum, the title, the year's range.
function videoErrors(video: ReturnType<typeof newVideo>): string[] {
  const errors = [];
  if (!["movie", "tv"].includes(video.video_type)) errors.push("Video type is not included in the list");
  if (strip(video.title) === "") errors.push("Title can't be blank");
  const { first, last } = releaseYears();
  if (video.year !== null && video.year < first) errors.push(`Year must be greater than or equal to ${first}`);
  if (video.year !== null && video.year > last) errors.push(`Year must be less than or equal to ${last}`);
  return errors;
}

const FALSE_VALUES = new Set(["", "0", "f", "F", "false", "FALSE", "off", "OFF"]);
const castBoolean = (value: Scalar) =>
  value !== null && value !== false && value !== 0 && !(typeof value === "string" && FALSE_VALUES.has(value));

// Video::Genres#genre_names=: "action, Crime" or a list, stripped and lower-cased. "animated" marks the
// video animated instead of filing a genre.
function genreNames(value: ParamValue | undefined) {
  if (value === undefined || value === null) return { names: [], animated: false };
  const list = typeof value === "string" ? value.split(",") : Array.isArray(value) ? value : null;
  if (!list || list.some((name) => typeof name !== "string")) throw new RailsCrash("genres must be names");
  const names = [...new Set((list as string[]).map((name) => downcase(strip(name))).filter((name) => name !== ""))];
  return { names: names.filter((name) => name !== "animated"), animated: names.includes("animated") };
}

// The genre tag, found or made, and the video's tagging of it, owned by the video's owner.
function tagStatements(db: D1Database, name: string, user: number, now: string) {
  return [
    db
      .prepare(
        `INSERT INTO "tags" ("name", "tag_type", "created_at", "updated_at") SELECT ?, 'genre', ?, ?
         WHERE NOT EXISTS (SELECT 1 FROM "tags" WHERE "name" = ? AND "tag_type" = 'genre')`,
      )
      .bind(name, now, now, name),
    db
      .prepare(
        `INSERT INTO "taggings" ("tag_id", "taggable_type", "taggable_id", "user_id", "created_at", "updated_at")
         VALUES ((SELECT "id" FROM "tags" WHERE "name" = ? AND "tag_type" = 'genre'), 'Video', (SELECT max("id") FROM "videos"), ?, ?, ?)`,
      )
      .bind(name, user, now, now),
  ];
}

const DETAILS = [
  "duration",
  "width",
  "height",
  "video_codec",
  "pixel_format",
  "audio_codec",
  "audio_channels",
  "bitrate",
  "container",
];

// PreparedVideo: the details to store, and ready, when the job would keep the file as it is.
function readyDetails(value: ParamValue | undefined) {
  if (value !== undefined && !isHash(value)) throw new RailsCrash("details must be a hash");
  const details = value === undefined ? {} : permitScalars(value, DETAILS);
  const audioChannels = castInteger(details.audio_channels ?? null);
  if (conversionStrategy({ ...details, audio_channels: audioChannels }) !== "none") return null;
  return {
    duration: castFloat(details.duration ?? null),
    width: castInteger(details.width ?? null),
    height: castInteger(details.height ?? null),
    video_codec: castText(details.video_codec ?? null),
    audio_codec: castText(details.audio_codec ?? null),
    audio_channels: audioChannels,
    bitrate: castInteger(details.bitrate ?? null),
    status: "ready",
  };
}

interface Folder {
  id: number;
  name: string;
  parent_id: number | null;
}

// Folder.find_or_create_named!: the one folder of the user's with that name, however deep, or a new
// top-level one. A name several folders share is refused, naming each by its path.
async function findOrCreateFolder(db: D1Database, user: number, name: string): Promise<Folder> {
  const { results: folders } = await db
    .prepare(`SELECT "id", "name", "parent_id" FROM "folders" WHERE "user_id" = ?`)
    .bind(user)
    .all<Folder>();
  const matches = folders.filter((folder) => folder.name === name).sort((a, b) => a.id - b.id);
  if (matches.length > 1) {
    const labels = matches.map((folder) => pathOf(folder, folders)).sort();
    throw new Refused(`Several folders are named ${name}: ${toSentence(labels)}`);
  }
  if (matches[0]) return matches[0];
  const now = railsTimestamp(new Date());
  return (await db
    .prepare(
      `INSERT INTO "folders" ("name", "user_id", "created_at", "updated_at") VALUES (?, ?, ?, ?) RETURNING "id", "name", "parent_id"`,
    )
    .bind(name, user, now, now)
    .first<Folder>())!;
}

// FolderTree#label: "TV › South Park › Season 1".
function pathOf(folder: Folder, folders: Folder[]): string {
  const parent = folders.find((candidate) => candidate.id === folder.parent_id);
  return parent ? `${pathOf(parent, folders)} › ${folder.name}` : folder.name;
}
