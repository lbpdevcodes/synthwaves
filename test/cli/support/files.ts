import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { onTestFinished } from "vitest";

// A folder of the test's own, gone when the test is.
export function scratch(): string {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "synthwaves-test-")));
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

export function place(folder: string, relative: string, contents: string | Buffer = "a movie"): string {
  const path = join(folder, relative);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, contents);
  return path;
}

// A stand-in for a command: a shell script.
export function tool(folder: string, name: string, script: string): string {
  const path = place(folder, name, `#!/bin/sh\n${script}\n`);
  chmodSync(path, 0o755);
  return path;
}

// Keeps what a script prints.
export class Output {
  text = "";
  write(text: string) {
    this.text += text;
  }
  get lines() {
    return this.text.split("\n").filter((line) => line !== "");
  }
}
