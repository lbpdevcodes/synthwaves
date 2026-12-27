import { basename, join } from "node:path";
import { lastLine } from "../lib/command.ts";
import { ScriptError } from "../lib/errors.ts";
import type { SubtitleStream, VideoTools } from "./video-tools.ts";

const TEXT_CODECS = ["subrip", "srt", "ass", "ssa", "mov_text", "webvtt", "text"];

// The text subtitle tracks inside a video file, written out as .srt files named the way the server reads
// a subtitle file's name: eng.srt, SDH.eng.srt. Image subtitles (Blu-ray PGS) can't become text, so they
// are left out.
export class EmbeddedSubtitles {
  readonly #tools: VideoTools;

  constructor(tools: VideoTools) {
    this.#tools = tools;
  }

  // The name each text track's file gets, in track order.
  async names(path: string): Promise<string[]> {
    return numbered((await this.#textTracks(path)).map(nameFor));
  }

  // Writes every text track to the folder in one pass, and answers the files.
  async extract(path: string, folder: string): Promise<string[]> {
    const tracks = await this.#textTracks(path);
    if (tracks.length === 0) return [];
    const files = numbered(tracks.map(nameFor)).map((name) => join(folder, `${name}.srt`));
    const outputs = tracks.flatMap((track, at) => ["-map", `0:${track.index}`, "-c:s", "srt", files[at]!]);
    const { code, stderr } = await this.#tools.ffmpeg(["-y", "-i", path, ...outputs]);
    if (code === 0) return files;
    throw new ScriptError(`could not read the subtitles inside ${basename(path)}: ${lastLine(stderr)}`);
  }

  async #textTracks(path: string): Promise<SubtitleStream[]> {
    const { subtitles } = await this.#tools.probe(path);
    return subtitles.filter((track) => TEXT_CODECS.includes(track.codec_name ?? ""));
  }
}

function nameFor({ tags, disposition }: SubtitleStream): string {
  const name = !tags?.language || tags.language === "und" ? "Subtitles" : tags.language;
  const captions = disposition?.hearing_impaired === 1 || /\b(SDH|HI|CC)\b/i.test(tags?.title ?? "");
  return captions ? `SDH.${name}` : name;
}

// eng, 2_eng, 3_eng: the server reads past the number and labels a repeat "English 2".
const numbered = (names: string[]) =>
  names.map((name, at) => {
    const seen = names.slice(0, at).filter((earlier) => earlier === name).length;
    return seen === 0 ? name : `${seen + 1}_${name}`;
  });
