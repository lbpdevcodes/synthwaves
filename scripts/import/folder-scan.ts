import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { downcase, extname } from "../../src/lib/ruby.ts";

const REASONS: Record<string, string> = { EACCES: "Permission denied", EPERM: "Operation not permitted" };

export type Unreadable = (folder: string, reason: string) => void;

// Every file under a folder. Hidden ones are left out, and links to folders aren't followed. A folder it
// may not read is left out too and named: macOS keeps ~/Movies/TV, the TV app's library, from a terminal
// that hasn't been given access to it.
export async function filesUnder(folder: string, unreadable: Unreadable): Promise<string[]> {
  const files = [];
  for (const entry of await entriesOf(folder, unreadable)) {
    const path = join(folder, entry.name);
    files.push(...(entry.isDirectory() ? await filesUnder(path, unreadable) : [path]));
  }
  return files;
}

async function entriesOf(folder: string, unreadable: Unreadable) {
  try {
    return (await readdir(folder, { withFileTypes: true })).filter((entry) => !entry.name.startsWith("."));
  } catch (error) {
    const reason = REASONS[(error as NodeJS.ErrnoException).code ?? ""];
    if (!reason) throw error;
    unreadable(folder, reason);
    return [];
  }
}

const VIDEOS = [".mkv", ".mp4", ".m4v", ".mov", ".avi", ".webm"];

// The video files under a folder, sorted by path. A download still in progress (Movie.mp4.part) is listed
// under the name it will have.
export async function videosUnder(folder: string, unreadable: Unreadable): Promise<string[]> {
  const paths = (await filesUnder(folder, unreadable)).map((path) => path.replace(/\.part$/, ""));
  return sortedByPath([...new Set(paths)].filter((path) => VIDEOS.includes(downcase(extname(path)))));
}

export const sortedByPath = (paths: string[]): string[] =>
  paths
    .map((path) => ({ path, key: downcase(path) }))
    .sort((a, b) => (a.key < b.key ? -1 : Number(a.key > b.key)))
    .map(({ path }) => path);
