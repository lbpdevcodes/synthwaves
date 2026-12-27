import { createReadStream } from "node:fs";
import { readdir } from "node:fs/promises";
import { basename as filenameOf, dirname, join } from "node:path";
import { basename, downcase, extname } from "../../src/lib/ruby.ts";
import { checksumOf } from "../lib/local-file.ts";
import { isFolder } from "./script.ts";

const EXTENSIONS = [".srt", ".vtt"];

// The subtitle files that came with a video: those in a Subs folder beside it, or in Subs/<video name>/,
// then those beside it named after it. A file found twice (Movie.srt and Subs/English.srt, byte for
// byte) is kept once, under its Subs name, which says more about it.
export async function subtitlesBeside(videoPath: string): Promise<string[]> {
  const folder = dirname(videoPath);
  const video = basename(filenameOf(videoPath));
  const subs = join(folder, "Subs");
  const beside = (await subtitlesIn(folder)).filter((path) => namedAfter(video, filenameOf(path)));
  return unique([...(await subtitlesIn(subs)), ...(await subtitlesIn(join(subs, video))), ...beside]);
}

// Show.S01E1.en.srt is named after Show.S01E1.mkv; Show.S01E10.en.srt is not.
const namedAfter = (video: string, name: string) =>
  downcase(name).startsWith(downcase(video)) && /^[ ._-]/.test(name.slice(video.length));

async function subtitlesIn(folder: string): Promise<string[]> {
  if (!isFolder(folder)) return [];
  const names = (await readdir(folder)).filter((name) => EXTENSIONS.includes(downcase(extname(name))));
  return names.sort().map((name) => join(folder, name));
}

async function unique(paths: string[]): Promise<string[]> {
  const found = new Map<string, string>();
  for (const path of paths) {
    const checksum = await checksumOf(createReadStream(path));
    if (!found.has(checksum)) found.set(checksum, path);
  }
  return [...found.values()];
}
