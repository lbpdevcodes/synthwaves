import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { toI } from "../../src/lib/ruby.ts";
import { linesOf, localTime } from "./folder-notes.ts";

const LOG = "synthwaves-uploaded-music.log";

// The songs of a folder that a server has, so a rerun sends none twice. A song is known by the MD5 of its
// file, so it can be renamed or moved, and each server by its URL. One line a song:
// "<md5><TAB>track 12<TAB>https://synthwaves.fm<TAB>2026-12-27 10:00:00<TAB>Brut/Turbo Killer.mp3".
export class MusicLog {
  readonly #path: string;
  readonly #host: string;
  readonly #tracks = new Map<string, number>();

  constructor(folder: string, host: string) {
    this.#path = join(folder, LOG);
    this.#host = host.replace(/\/+$/, "");
    for (const [checksum, track, sentTo] of linesOf(this.#path).map((line) => line.split("\t"))) {
      if (sentTo === this.#host) this.#tracks.set(checksum!, toI(track!.replace(/^track /, "")));
    }
  }

  trackFor(checksum: string): number | undefined {
    return this.#tracks.get(checksum);
  }

  record(checksum: string, trackId: number, name: string) {
    this.#tracks.set(checksum, trackId);
    const line = [checksum, `track ${trackId}`, this.#host, localTime(new Date()), name].join("\t");
    appendFileSync(this.#path, `${line}\n`);
  }
}
