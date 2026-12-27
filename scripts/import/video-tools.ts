import { execute, lastLine, type Ran, type RunOptions } from "../lib/command.ts";
import { ScriptError } from "../lib/errors.ts";
import { probeArgs, videoDetails, type VideoDetails } from "../lib/video.ts";

export interface SubtitleStream {
  index: number;
  codec_name?: string;
  tags?: { language?: string; title?: string };
  disposition?: { hearing_impaired?: number };
}

export interface Probe {
  details: VideoDetails;
  subtitles: SubtitleStream[];
}

export interface ToolOptions {
  signal?: AbortSignal;
  ffmpeg?: string;
  ffprobe?: string;
}

// ffmpeg and ffprobe, as the imports run them. Unlike the Mac worker's probe, a file ffprobe can't read
// stops the import, with ffprobe's reason.
export class VideoTools {
  readonly #signal: AbortSignal | undefined;
  readonly #ffmpeg: string;
  readonly #ffprobe: string;

  constructor({ signal, ffmpeg = "ffmpeg", ffprobe = "ffprobe" }: ToolOptions = {}) {
    this.#signal = signal;
    this.#ffmpeg = ffmpeg;
    this.#ffprobe = ffprobe;
  }

  async probe(path: string): Promise<Probe> {
    // The last -v wins, so this one goes after the worker's own.
    const { code, stdout, stderr } = await this.#run(this.#ffprobe, [...probeArgs(path), "-v", "error"]);
    // ffprobe's last line names the problem, after the path.
    if (code !== 0) throw new ScriptError(`could not read ${path} as a video: ${withoutPath(lastLine(stderr), path)}`);
    const { streams = [] } = JSON.parse(stdout) as { streams?: (SubtitleStream & { codec_type?: string })[] };
    return { details: videoDetails(stdout), subtitles: streams.filter((stream) => stream.codec_type === "subtitle") };
  }

  ffmpeg(args: string[], onLine?: RunOptions["onLine"]): Promise<Ran> {
    return this.#run(this.#ffmpeg, ["-v", "error", ...args], onLine);
  }

  async #run(command: string, args: string[], onLine?: RunOptions["onLine"]): Promise<Ran> {
    try {
      return await execute(command, args, { signal: this.#signal, onLine });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      throw new ScriptError(
        `${command} is not installed: install ffmpeg (brew install ffmpeg), or pass --no-encode to let the server convert the video`,
        { cause: error },
      );
    }
  }
}

const withoutPath = (line: string, path: string) => (line.startsWith(`${path}: `) ? line.slice(path.length + 2) : line);
