// synthwaves process: does on this Mac what Rails' conversion queue did on the server. It takes the
// Worker's pending work (GET /api/import/work), runs the Rails jobs' own ffmpeg, ffprobe and tag
// reading on each file, and reports each result. It runs until nothing is left that it hasn't tried,
// and does nothing when nothing is pending.
//
//   SYNTHWAVES_CLIENT_ID=bc_... SYNTHWAVES_SECRET_KEY=... node scripts/process/main.ts [--host URL]
//
// Needs ffmpeg and ffprobe (brew install ffmpeg). Files stream to and from disk, never into memory, so
// a film converts in the temp folder's room, not the Mac's RAM. A converted file over 5 GB is refused by
// storage's one-PUT limit: send that one with bin/import_video, which uploads in parts.
import { createWriteStream, existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeWebStream } from "node:stream/web";
import { parseArgs } from "node:util";
import { parseFile } from "music-metadata";
import { conversionStrategy } from "../../src/videos/conversion-strategy.ts";
import { SynthwavesApi } from "../lib/api.ts";
import { execute, lastLine } from "../lib/command.ts";
import { Connection } from "../lib/connection.ts";
import { durationArgs, loudnessArgs, mp3Args, parseLoudness } from "../lib/ffmpeg.ts";
import { localFile } from "../lib/local-file.ts";
import { conversionArgs, probeArgs, thumbnailArgs, videoDetails } from "../lib/video.ts";
import { WorkApi, type WorkItem } from "./api.ts";
import { tagsOf, type Tags } from "../lib/tags.ts";

const { values } = parseArgs({
  options: { host: { type: "string", default: process.env.SYNTHWAVES_HOST ?? "https://synthwaves.fm" } },
});
const clientId = process.env.SYNTHWAVES_CLIENT_ID;
const secretKey = process.env.SYNTHWAVES_SECRET_KEY;
if (!clientId || !secretKey) {
  console.error("Set SYNTHWAVES_CLIENT_ID and SYNTHWAVES_SECRET_KEY (an API key from /api_keys).");
  process.exit(2);
}
const api = new WorkApi(new SynthwavesApi(new Connection(), { host: values.host!, clientId, secretKey }));

type Handler = (item: WorkItem, path: string) => Promise<Record<string, unknown>>;

const HANDLERS: Record<string, Handler> = {
  // MetadataExtractor, as the upload's request ran it.
  tags: async (_item, path) => tagResult(await readTags(path)),
  // TrackAudioAttachmentService: the file's duration and bitrate.
  audio_details: async (_item, path) => {
    const tags = await readTags(path);
    return { duration: tags.duration, bitrate: tags.bitrate };
  },
  // LoudnessAnalysisJob, through LoudnessAnalyzer.
  loudness: async (_item, path) => {
    const { integrated_lufs, gain_db } = parseLoudness((await run("ffmpeg", loudnessArgs(path))).stderr);
    return { loudness_lufs: integrated_lufs, loudness_gain_db: gain_db };
  },
  // AudioConversionJob: LAME at -q:a 0, the MP3's own tags, and its duration from ffprobe when they give
  // none. The MP3 goes up as a direct upload named after the source.
  convert_audio: async (item, path) => {
    const output = `${path}.mp3`;
    await run("ffmpeg", mp3Args(path, output));
    const tags = await readTags(output);
    const duration = tags.duration ?? probedDuration((await run("ffprobe", durationArgs(output))).stdout);
    const signed = await api.upload(await localFile(output, renamed(item, ".mp3"), "audio/mpeg"));
    return { ...tagResult(tags), duration, signed_blob_id: signed };
  },
  // VideoConversionJob: the cheapest conversion browsers need (VideoConversionStrategy), the thumbnail
  // from the file it keeps (a thumbnail that fails is left out, as there), and that file's details.
  convert_video: async (item, path) => {
    const details = await probe(path);
    const strategy = conversionStrategy(details);
    const output = `${path}.mp4`;
    const thumbnail = `${path}_thumb.jpg`;
    if (strategy !== "none") await run("ffmpeg", conversionArgs(strategy, path, output));
    const kept = strategy === "none" ? path : output;
    await run("ffmpeg", thumbnailArgs(kept, thumbnail, details.duration)).catch(() => undefined);
    return {
      ...(strategy === "none"
        ? {}
        : { signed_blob_id: await api.upload(await localFile(output, renamed(item, ".mp4"), "video/mp4")) }),
      ...(existsSync(thumbnail)
        ? { thumbnail_signed_blob_id: await api.upload(await localFile(thumbnail, "thumbnail.jpg", "image/jpeg")) }
        : {}),
      details: strategy === "none" ? details : await probe(output),
    };
  },
};

// Takes what is pending and new to this run, so work a result queues (a conversion's loudness) runs in
// the same run, and work that failed isn't tried twice in it.
async function main() {
  const tried = new Set<number>();
  let done = 0;
  let failed = 0;
  for (;;) {
    // One item per listing: the listing signs each file's URL for an hour, and a film's conversion can
    // outlast that, so the next item's URL must be signed when its turn comes.
    const item = (await api.pending()).find((listed) => !tried.has(listed.id) && HANDLERS[listed.kind]);
    if (!item) break;
    tried.add(item.id);
    const label = `${item.kind} for ${item.track_id ? `track ${item.track_id}` : `video ${item.video_id}`} (${item.file.filename})`;
    try {
      await api.report(item.id, await withFile(item, (path) => HANDLERS[item.kind]!(item, path)));
      done += 1;
      console.log(`Done: ${label}`);
    } catch (error) {
      failed += 1;
      const message = (error as Error).message;
      console.error(`Failed: ${label}: ${message}`);
      await api.fail(item.id, message).catch(() => undefined);
    }
  }
  console.log(`${done} done, ${failed} failed.`);
  process.exit(failed > 0 ? 1 : 0);
}

// The item's file, downloaded into a folder of its own that goes when the work does.
async function withFile<T>(item: WorkItem, work: (path: string) => Promise<T>): Promise<T> {
  const folder = await mkdtemp(join(tmpdir(), "synthwaves-process-"));
  try {
    const response = await fetch(item.file.url);
    if (!response.ok) throw new Error(`storage answered ${response.status} to the download`);
    const path = join(folder, `source${/\.\w+$/.exec(item.file.filename)?.[0] ?? ""}`);
    // The Worker's and Node's stream types share a tsconfig here; at run time this is Node's.
    await pipeline(Readable.fromWeb(response.body! as unknown as NodeWebStream), createWriteStream(path));
    return await work(path);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

async function readTags(path: string): Promise<Tags> {
  return tagsOf(await parseFile(path, { duration: true }));
}

// The tags as a result: the picture as the import API takes one, in base64 with its type.
function tagResult({ cover_art, ...tags }: Tags): Record<string, unknown> {
  return cover_art
    ? { ...tags, cover_art: Buffer.from(cover_art.data).toString("base64"), cover_art_mime_type: cover_art.mime_type }
    : tags;
}

function probedDuration(stdout: string): number | null {
  const value = Number.parseFloat(stdout.trim());
  return Number.isFinite(value) ? value : null;
}

// VideoMetadataExtractor runs ffprobe in backticks: a file it can't read gives no details, and the job
// goes on to convert it, which is the step that fails.
async function probe(path: string) {
  return videoDetails((await run("ffprobe", probeArgs(path)).catch(() => ({ stdout: "" }))).stdout);
}

const renamed = (item: WorkItem, extension: string) => item.file.filename.replace(/\.\w+$/, extension);

async function run(command: string, args: string[]) {
  const ran = await execute(command, args).catch((error: Error) => {
    throw new Error(`${command} could not run: ${error.message}`, { cause: error });
  });
  if (ran.code !== 0) throw new Error(`${command} failed: ${lastLine(ran.stderr) || `exit ${ran.code}`}`);
  return ran;
}

await main();
