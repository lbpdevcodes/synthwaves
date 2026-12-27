import type { Printer } from "../lib/meter.ts";

// What a folder import did, printed once it has been through every file.
export class FolderReport {
  readonly #out: Printer;
  readonly #lists = { Uploaded: [] as string[], Skipped: [] as string[], Failed: [] as string[] };
  readonly #checks: string[] = [];

  constructor(out: Printer) {
    this.#out = out;
  }

  uploaded(title: string, filedAs: string) {
    this.#lists.Uploaded.push(`"${title}" (${filedAs})`);
  }

  skipped(title: string, reason: string) {
    this.#lists.Skipped.push(`"${title}" (${reason})`);
  }

  failed(title: string, reason: string) {
    this.#lists.Failed.push(`"${title}" (${reason})`);
  }

  // A video that went up, but one of its subtitle files didn't.
  check(title: string, videoId: number, problem: string) {
    this.#checks.push(`Check: "${title}" is up as video ${videoId}, but ${problem}; add it on the video's edit page`);
  }

  print() {
    const lists = Object.entries(this.#lists).map(([heading, items]) =>
      items.length ? `${heading} ${items.length}: ${items.join(", ")}` : `${heading} 0`,
    );
    this.#out.write(`\n${[...this.#checks, ...lists].join("\n")}\n`);
  }

  get success(): boolean {
    return this.#lists.Failed.length === 0 && this.#checks.length === 0;
  }
}
