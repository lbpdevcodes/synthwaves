import { appendFileSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { strip, toI } from "../../src/lib/ruby.ts";
import { ScriptError } from "../lib/errors.ts";
import { episodeIn, episodeNamed, sameEpisode } from "./file-names.ts";
import { isFile } from "./script.ts";

// The two files bin/import_videos keeps in the folder it imports. bin/import_video keeps the log too.

const TITLES = "synthwaves-titles.txt";
export const UPLOAD_LOG = "synthwaves-uploaded.log";

// Corrections to the titles read from file names, one a line: "Theres Something About Mary = There's
// Something About Mary". Blank lines and # comments are skipped.
export class TitleFixes {
  readonly #fixes = new Map<string, string>();

  constructor(folder: string) {
    linesOf(join(folder, TITLES)).forEach((line, at) => {
      if (strip(line) === "" || line.startsWith("#")) return;
      const equals = line.indexOf("=");
      if (equals === -1) throw new ScriptError(`${TITLES} line ${at + 1} has no "=" between the two titles: ${line}`);
      this.#fixes.set(strip(line.slice(0, equals)), strip(line.slice(equals + 1)));
    });
  }

  apply(title: string): string {
    return this.#fixes.get(title) ?? title;
  }
}

export interface Filed {
  videoId: number;
  // False when the video may be another episode with the same title.
  sure: boolean;
}

// The videos a server has filed, so none goes up twice. One line a video, its file's name, size and server
// last: "Shrek<TAB>video 1320<TAB>2026-11-11 22:40:00<TAB>Shrek.2001.mkv<TAB>7340032<TAB>https://synthwaves.fm".
// Rails' script wrote only the first three, and those lines count for any server.
export class UploadLog {
  readonly #folder: string;
  readonly #host: string;

  constructor(folder: string, host: string) {
    this.#folder = folder;
    this.#host = host.replace(/\/+$/, "");
  }

  // The video filed under this title, as bin/import_videos asks. A series' episodes can share one, since a
  // title stops at the year (Fargo.2014.S01E02.mkv is "Fargo"), so the episode has to match too. A line
  // from Rails' script names no file: unless its title numbers the episode, it isn't sure which it means.
  filed(path: string, title: string): Filed | null {
    const episode = episodeIn(path);
    const named = sameEpisode(episode, {}) || sameEpisode(episode, episodeNamed(title));
    const own = this.#videoIn(
      (fields) => fields[0] === title && (fields[3] ? sameEpisode(episode, episodeIn(fields[3])) : named),
    );
    if (own !== null) return { videoId: own, sure: true };
    const perhaps = this.#videoIn((fields) => fields[0] === title && !fields[3]);
    return perhaps === null ? null : { videoId: perhaps, sure: false };
  }

  // The id this very file was filed as, as bin/import_video asks: two files can share a title.
  filedAs(path: string): number | null {
    const [name, size] = this.#identify(path);
    return this.#videoIn((fields) => fields[3] === name && fields[4] === size);
  }

  record(path: string, title: string, videoId: number) {
    const line = [title, `video ${videoId}`, localTime(new Date()), ...this.#identify(path), this.#host];
    appendFileSync(this.#path, `${line.join("\t")}\n`);
  }

  // The last line that matches: a video sent again has the newer id.
  #videoIn(matches: (fields: string[]) => boolean): number | null {
    const entries = linesOf(this.#path).map((line) => line.split("\t"));
    const entry = entries.findLast((fields) => (fields[5] ?? this.#host) === this.#host && matches(fields));
    return entry ? toI(entry[1]?.replace(/^video /, "")) : null;
  }

  #identify(path: string): [name: string, size: string] {
    return [relative(this.#folder, path), String(statSync(path).size)];
  }

  get #path(): string {
    return join(this.#folder, UPLOAD_LOG);
  }
}

export const linesOf = (path: string): string[] => (isFile(path) ? readFileSync(path, "utf8").split(/\r?\n/) : []);

export function localTime(now: Date): string {
  const two = (value: number) => String(value).padStart(2, "0");
  const day = [now.getFullYear(), two(now.getMonth() + 1), two(now.getDate())].join("-");
  return `${day} ${[now.getHours(), now.getMinutes(), now.getSeconds()].map(two).join(":")}`;
}
