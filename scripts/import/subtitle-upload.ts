import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import type { SynthwavesApi } from "../lib/api.ts";
import { ScriptError } from "../lib/errors.ts";
import type { Printer } from "../lib/meter.ts";

// Adds subtitle files to a video the server has filed, and answers what failed, one line a file with the
// reason. One refused file doesn't stop the rest, since the video is already up.
export class SubtitleUpload {
  readonly #api: SynthwavesApi;
  readonly #out: Printer;

  constructor(api: SynthwavesApi, out: Printer) {
    this.#api = api;
    this.#out = out;
  }

  async call(videoId: number, paths: string[]): Promise<string[]> {
    const failures = [];
    for (const path of paths) {
      try {
        this.#out.write(`Added subtitles: ${await this.#add(videoId, path)}\n`);
      } catch (error) {
        if (!(error instanceof ScriptError)) throw error;
        failures.push(`${basename(path)}: ${error.message}`);
      }
    }
    return failures;
  }

  // The bytes go in base64: a subtitle file need not be UTF-8, and JSON must be.
  async #add(videoId: number, path: string): Promise<string> {
    const body = { filename: basename(path), content_base64: (await readFile(path)).toString("base64") };
    const request = { failure: "subtitle rejected", body };
    return (await this.#api.post<{ label: string }>(`api/import/videos/${videoId}/subtitles`, request)).label;
  }
}
