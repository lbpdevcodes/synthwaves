import { existsSync } from "node:fs";
import { execute } from "../lib/command.ts";

// Why a video isn't ready to upload yet: a download client still has a .part file for it, or a program
// still has the file open to write.
export async function unfinishedReason(path: string): Promise<string | null> {
  if (existsSync(`${path}.part`)) return "still downloading";
  return (await beingWritten(path)) ? "still being written" : null;
}

// lsof -Fa prints each open descriptor's access mode as "ar", "aw" or "au". A Mac has lsof; without it,
// nothing is known to be writing.
async function beingWritten(path: string): Promise<boolean> {
  const { stdout } = await execute("lsof", ["-Fa", "--", path]).catch(() => ({ stdout: "" }));
  return /^a[wu]$/m.test(stdout);
}
