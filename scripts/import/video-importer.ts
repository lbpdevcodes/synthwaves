import { basename } from "node:path";
import { downcase, extname } from "../../src/lib/ruby.ts";
import type { SynthwavesApi } from "../lib/api.ts";
import { ScriptError } from "../lib/errors.ts";
import { localFile } from "../lib/local-file.ts";
import type { Uploads } from "../lib/uploads.ts";
import type { Preparer } from "./encoder.ts";
import { isFile } from "./script.ts";

export interface VideoFields {
  title?: string;
  folder_name?: string;
  season_number?: number;
  episode_number?: number;
  video_type?: string;
  year?: number;
  genres?: string[];
  animated?: boolean;
}

export interface FiledVideo {
  id: number;
  title: string;
  status: string;
}

const CONTENT_TYPES: Record<string, string> = {
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".mov": "video/quicktime",
  ".mkv": "video/x-matroska",
  ".webm": "video/webm",
  ".avi": "video/x-msvideo",
  ".jpg": "image/jpeg",
};

// Uploads a video file to storage, then files it as a video, with its details and thumbnail when the
// preparer has them.
export class VideoImporter {
  readonly #api: SynthwavesApi;
  readonly #uploads: Uploads;
  readonly #preparer: Preparer;

  constructor(api: SynthwavesApi, uploads: Uploads, preparer: Preparer) {
    this.#api = api;
    this.#uploads = uploads;
    this.#preparer = preparer;
  }

  async call(path: string, fields: VideoFields): Promise<FiledVideo> {
    if (!isFile(path)) throw new ScriptError(`no such file: ${path}`);
    return this.#preparer.prepare(path, async (prepared) => {
      const signed_blob_id = await this.#store(prepared);
      const ready = await this.#preparer.readyDetails(prepared, (thumbnail) => this.#store(thumbnail));
      const body = { signed_blob_id, ...fields, ...ready };
      return this.#api.post<FiledVideo>("api/import/videos", { failure: "video import rejected", body });
    });
  }

  async #store(path: string): Promise<string> {
    if (!isFile(path)) throw new ScriptError(`no such file: ${path}`);
    const type = CONTENT_TYPES[downcase(extname(path))] ?? "application/octet-stream";
    return this.#uploads.store(await localFile(path, basename(path), type));
  }
}
