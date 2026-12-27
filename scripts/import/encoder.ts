import { basename as filenameOf, join } from "node:path";
import { basename, toI } from "../../src/lib/ruby.ts";
import { conversionStrategy } from "../../src/videos/conversion-strategy.ts";
import { lastLine } from "../lib/command.ts";
import { ScriptError } from "../lib/errors.ts";
import { Meter, type Printer } from "../lib/meter.ts";
import { conversionArgs, thumbnailArgs, type Strategy, type VideoDetails } from "../lib/video.ts";
import { inTemporaryFolder } from "./temporary.ts";
import type { VideoTools } from "./video-tools.ts";

export interface ReadyDetails {
  details?: VideoDetails;
  thumbnail_signed_blob_id?: string;
}

// What decides the file an import uploads, and what to file it with.
export interface Preparer {
  prepare<T>(path: string, upload: (path: string) => Promise<T>): Promise<T>;
  readyDetails(path: string, store: (thumbnail: string) => Promise<string>): Promise<ReadyDetails>;
}

// --no-encode: the file goes up as it is, and the Mac worker converts it and makes its thumbnail.
export class PassThrough implements Preparer {
  prepare<T>(path: string, upload: (path: string) => Promise<T>): Promise<T> {
    return upload(path);
  }

  readyDetails(): Promise<ReadyDetails> {
    return Promise.resolve({});
  }
}

// Hands over the file to upload: the source, when it plays as it is, or else a temporary copy converted
// here with the Mac worker's own settings, so nothing is left to convert.
export class Encoder implements Preparer {
  readonly #tools: VideoTools;
  readonly #out: Printer;

  constructor(tools: VideoTools, out: Printer) {
    this.#tools = tools;
    this.#out = out;
  }

  async prepare<T>(path: string, upload: (path: string) => Promise<T>): Promise<T> {
    const { details } = await this.#tools.probe(path);
    const strategy = conversionStrategy(details);
    if (strategy === "none") return upload(path);
    return inTemporaryFolder(async (folder) => upload(await this.#encode(path, strategy, details, folder)));
  }

  // The details and thumbnail the Mac worker would make of a file it keeps as it is. With them the video
  // is filed ready. A file it would still convert gets nothing, and neither does one with no thumbnail:
  // the worker then makes both.
  async readyDetails(path: string, store: (thumbnail: string) => Promise<string>): Promise<ReadyDetails> {
    try {
      const { details } = await this.#tools.probe(path);
      if (conversionStrategy(details) !== "none") return {};
      return await inTemporaryFolder(async (folder) => ({
        details,
        thumbnail_signed_blob_id: await store(await this.#thumbnail(path, details, folder)),
      }));
    } catch (error) {
      if (!(error instanceof ScriptError)) throw error;
      this.#out.write(`The server will make the thumbnail: ${error.message}\n`);
      return {};
    }
  }

  async #encode(path: string, strategy: Strategy, details: VideoDetails, folder: string): Promise<string> {
    const filename = filenameOf(path);
    const copy = join(folder, `${basename(filename)}.mp4`);
    // ffmpeg reports its progress in microseconds of output written, as key=value lines.
    const meter = new Meter(`Encoding ${filename}`, Math.trunc((details.duration ?? 0) * 1_000_000), this.#out);
    const track = (line: string) => {
      const [key, value] = line.trim().split("=");
      if (key === "out_time_us") meter.update(Math.max(toI(value), 0));
      if (key === "progress" && value === "end") meter.finish();
    };
    const args = ["-nostats", "-progress", "pipe:1", ...conversionArgs(strategy, path, copy)];
    const { code, stderr } = await this.#tools.ffmpeg(args, track);
    if (code !== 0) throw new ScriptError(`encoding ${filename} failed (exit ${code}): ${reasonIn(stderr)}`);
    return copy;
  }

  async #thumbnail(path: string, details: VideoDetails, folder: string): Promise<string> {
    const jpeg = join(folder, "thumbnail.jpg");
    const { code, stderr } = await this.#tools.ffmpeg(thumbnailArgs(path, jpeg, details.duration));
    if (code !== 0) throw new ScriptError(lastLine(stderr));
    return jpeg;
  }
}

function reasonIn(stderr: string): string {
  const lines = stderr.split("\n").map((line) => line.trim());
  return lines.filter((line) => line !== "" && line !== "Conversion failed!").at(-1) ?? "no details";
}
