import { basename } from "node:path";
import { ScriptError } from "../lib/errors.ts";
import type { Printer } from "../lib/meter.ts";
import type { EmbeddedSubtitles } from "./embedded-subtitles.ts";
import { episodeIn, isSampleClip, titleFrom } from "./file-names.ts";
import { TitleFixes, type UploadLog } from "./folder-notes.ts";
import { FolderReport } from "./folder-report.ts";
import { videosUnder } from "./folder-scan.ts";
import { subtitlesBeside } from "./subtitle-files.ts";
import type { SubtitleUpload } from "./subtitle-upload.ts";
import { inTemporaryFolder } from "./temporary.ts";
import { unfinishedReason } from "./unfinished-download.ts";
import type { VideoFields, VideoImporter } from "./video-importer.ts";

interface Item {
  path: string;
  file: string;
  title: string;
}

export interface Uploading {
  importer: VideoImporter;
  subtitles: SubtitleUpload;
  // What every video of the run is filed with (--type, --genre, --animated).
  fields: VideoFields;
}

// Every finished video under a folder, each under the title its file name gives, corrected by the
// folder's titles file, and skipping the titles its log says are up already.
export class FolderImport {
  readonly #folder: string;
  readonly #out: Printer;
  readonly #embedded: EmbeddedSubtitles;
  readonly #log: UploadLog;

  constructor(folder: string, out: Printer, embedded: EmbeddedSubtitles, log: UploadLog) {
    this.#folder = folder;
    this.#out = out;
    this.#embedded = embedded;
    this.#log = log;
  }

  // Says what an upload would send and skip, and uploads nothing.
  async plan() {
    for (const item of await this.#items()) this.#say(await this.#planned(item));
  }

  // Uploads one video at a time. True when every ready one went up with all its subtitles.
  async upload(uploading: Uploading): Promise<boolean> {
    const report = new FolderReport(this.#out);
    for (const item of await this.#items()) await this.#import(item, uploading, report);
    report.print();
    return report.success;
  }

  async #items(): Promise<Item[]> {
    const fixes = new TitleFixes(this.#folder);
    const videos = await videosUnder(this.#folder, (folder, reason) =>
      this.#say(`Skipping the folder ${folder}: it can't be read (${reason})`),
    );
    return videos.map((path) => ({ path, file: basename(path), title: fixes.apply(titleFrom(path)) }));
  }

  async #planned(item: Item): Promise<string> {
    try {
      const reason = await this.#skipReason(item);
      if (reason) return skipping(item, reason);
      const subtitles = await this.#subtitlesDescribed(item);
      return `Would upload "${item.title}" (${item.file})${episodeDescribed(item)} with ${subtitles}`;
    } catch (error) {
      return skipping(item, reasonOf(error));
    }
  }

  async #import(item: Item, uploading: Uploading, report: FolderReport) {
    try {
      const reason = await this.#skipReason(item);
      if (reason) {
        this.#say(skipping(item, reason));
        return report.skipped(item.title, reason);
      }
      this.#say(`\n=== "${item.title}" (${item.file})`);
      await inTemporaryFolder(async (folder) =>
        this.#send(item, await this.#subtitlesFor(item, folder), uploading, report),
      );
    } catch (error) {
      const reason = reasonOf(error);
      this.#say(`Failed: ${reason}`);
      report.failed(item.title, reason);
    }
  }

  // The log records a filed video before its subtitles go, so a refused subtitle can never lead to the
  // video being uploaded twice.
  async #send(item: Item, files: string[], { importer, subtitles, fields }: Uploading, report: FolderReport) {
    const filed = await importer.call(item.path, { ...fields, title: item.title, ...episodeIn(item.path) });
    this.#log.record(item.path, item.title, filed.id);
    this.#say(`Filed "${filed.title}" as video ${filed.id} (${filed.status}).`);
    for (const problem of await subtitles.call(filed.id, files)) report.check(item.title, filed.id, problem);
    report.uploaded(item.title, `video ${filed.id}`);
  }

  // A sample is named first: it can share the release's title, so the log would call it uploaded already.
  async #skipReason({ path, title }: Item): Promise<string | null> {
    if (isSampleClip(path)) return "a sample clip";
    const filed = this.#log.filed(path, title);
    if (!filed) return unfinishedReason(path);
    return filed.sure ? `uploaded already as video ${filed.videoId}` : unsureReason(path, filed.videoId);
  }

  // The files beside the video, or else the text tracks inside it.
  async #subtitlesFor({ path }: Item, folder: string): Promise<string[]> {
    const beside = await subtitlesBeside(path);
    return beside.length ? beside : this.#embedded.extract(path, folder);
  }

  async #subtitlesDescribed({ path }: Item): Promise<string> {
    const beside = (await subtitlesBeside(path)).length;
    if (beside) return counted(beside, "subtitle file");
    const inside = (await this.#embedded.names(path)).length;
    return inside ? `${counted(inside, "subtitle track")} from inside the file` : "no subtitles";
  }

  #say(line: string) {
    this.#out.write(`${line}\n`);
  }
}

const skipping = ({ title, file }: Item, reason: string) => `Skipping "${title}" (${file}): ${reason}`;

// Skipped rather than sent, since the API can't delete a video uploaded twice.
function unsureReason(path: string, videoId: number): string {
  const { season_number, episode_number } = episodeIn(path);
  const command = `bin/import_video --season ${season_number} --episode ${episode_number}`;
  return `video ${videoId} has this title, and the log doesn't say which episode it is; if it isn't this one, upload this file with ${command}`;
}

const counted = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

function episodeDescribed({ path }: Item): string {
  const { season_number, episode_number } = episodeIn(path);
  return season_number === undefined ? "" : ` as season ${season_number}, episode ${episode_number},`;
}

// One video's trouble doesn't stop the rest; Ctrl-C and bugs do.
function reasonOf(error: unknown): string {
  if (error instanceof ScriptError) return error.message;
  throw error;
}
