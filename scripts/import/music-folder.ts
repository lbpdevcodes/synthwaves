import { readdir, rmdir, unlink } from "node:fs/promises";
import { dirname, relative } from "node:path";
import { ScriptError } from "../lib/errors.ts";
import type { LocalFile } from "../lib/local-file.ts";
import type { Printer } from "../lib/meter.ts";
import { musicFile, type MusicImporter } from "./music-importer.ts";
import type { MusicLog } from "./music-log.ts";

type Outcome = "created" | "existing" | "skipped" | "failed";

// The music files of a folder, sent one at a time. What the log says is up already isn't sent again.
export class MusicFolder {
  readonly #folder: string;
  readonly #files: string[];
  readonly #log: MusicLog;
  readonly #out: Printer;

  constructor(folder: string, files: string[], log: MusicLog, out: Printer) {
    this.#folder = folder;
    this.#files = files;
    this.#log = log;
    this.#out = out;
  }

  // Says what an upload would send and skip, and uploads nothing.
  async plan() {
    let sending = 0;
    for (const path of this.#files) {
      const track = this.#log.trackFor((await musicFile(path)).checksum);
      if (track === undefined) sending += 1;
      this.#say(
        track === undefined
          ? `Would upload ${this.#nameOf(path)}`
          : `Skipping ${this.#nameOf(path)}: uploaded already as track ${track}`,
      );
    }
    const all = this.#files.length;
    this.#say(`${sending} of ${all} audio file${all === 1 ? "" : "s"} to upload.`);
  }

  // True when nothing failed. Deleting takes each file the server has from this computer.
  async upload(importer: MusicImporter, { deleting }: { deleting: boolean }): Promise<boolean> {
    const counts: Record<Outcome, number> = { created: 0, existing: 0, skipped: 0, failed: 0 };
    for (const [at, path] of this.#files.entries()) {
      const outcome = await this.#send(importer, path, `[${at + 1}/${this.#files.length}]`, deleting);
      counts[outcome] += 1;
      if (deleting && outcome !== "failed") await this.#delete(path);
    }
    const { created, existing, skipped, failed } = counts;
    const deleted = deleting ? `, ${created + existing + skipped} deleted from this computer` : "";
    this.#say(`Done: ${created} created, ${existing} already existed, ${skipped} skipped, ${failed} failed${deleted}`);
    return failed === 0;
  }

  async #send(importer: MusicImporter, path: string, label: string, deleting: boolean): Promise<Outcome> {
    try {
      const file = await musicFile(path);
      const track = await this.#uploadedAs(importer, file, deleting);
      if (track !== undefined) {
        this.#say(`${label} ${this.#nameOf(path)} — skipped, uploaded already as track ${track}`);
        return "skipped";
      }
      const { id, title, artist, created } = await importer.call(file);
      this.#log.record(file.checksum, id, this.#nameOf(path));
      this.#say(`${label} "${title}" by ${artist} — ${created ? "created" : "already there"}`);
      return created ? "created" : "existing";
    } catch (error) {
      if (!(error instanceof ScriptError)) throw error;
      this.#say(`${label} ${this.#nameOf(path)} — FAILED (${error.message})`);
      return "failed";
    }
  }

  // The log's word is enough to skip a file, never to delete one: the track may since have been deleted
  // from the server, which would leave no copy.
  async #uploadedAs(importer: MusicImporter, file: LocalFile, deleting: boolean): Promise<number | undefined> {
    const track = this.#log.trackFor(file.checksum);
    if (track === undefined || !deleting) return track;
    return (await importer.hasAudio(track)) ? track : undefined;
  }

  // Deletes the file, then each folder above it that is left empty, stopping at the one being imported.
  async #delete(path: string) {
    await unlink(path);
    let parent = dirname(path);
    while (parent !== this.#folder && (await readdir(parent)).length === 0) {
      await rmdir(parent);
      parent = dirname(parent);
    }
  }

  #nameOf(path: string): string {
    return relative(this.#folder, path);
  }

  #say(line: string) {
    this.#out.write(`${line}\n`);
  }
}
