import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { conversionStrategy } from "../../../src/videos/conversion-strategy.ts";
import { probeArgs, videoDetails } from "../../../scripts/lib/video.ts";

// One-second clips made with the real ffmpeg, for tests that mean nothing without it.

const ffmpeg = (...args: string[]) => execFileSync("ffmpeg", ["-v", "error", "-y", ...args]);

export function hasTools(): boolean {
  try {
    for (const tool of ["ffmpeg", "ffprobe"]) execFileSync(tool, ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

export function make(path: string, codecs: string[], seconds = 1): string {
  mkdirSync(dirname(path), { recursive: true });
  const picture = ["-f", "lavfi", "-i", `testsrc2=s=320x240:r=24:d=${seconds}`];
  ffmpeg(...picture, "-f", "lavfi", "-i", `sine=d=${seconds}`, "-c:a", "aac", ...codecs, "-shortest", path);
  return path;
}

const H264 = ["-c:v", "libx264"];
const TEN_BIT = ["-pix_fmt", "yuv420p10le"];

export const clips = {
  h264: (folder: string) => make(join(folder, "clip.mp4"), [...H264, "-ac", "2"]),
  mpeg4Surround: (folder: string) => make(join(folder, "clip.mkv"), ["-c:v", "mpeg4", "-ac", "6"]),
  ac3: (folder: string) => make(join(folder, "ac3.mkv"), [...H264, "-c:a", "ac3", "-ac", "2"]),
  surround: (folder: string) => make(join(folder, "surround.mp4"), [...H264, "-ac", "6"]),
  h264TenBit: (folder: string) => make(join(folder, "ten-bit.mp4"), [...H264, ...TEN_BIT, "-ac", "2"]),
  hevcTenBit: (folder: string) =>
    make(join(folder, "hevc.mkv"), ["-c:v", "libx265", "-x265-params", "log-level=error", ...TEN_BIT, "-ac", "2"]),
  matroska: (folder: string) => make(join(folder, "stereo.mkv"), [...H264, "-ac", "2"]),
};

export interface Track {
  language?: string;
  title?: string;
  text: string;
}

// H.264 in Matroska with a text subtitle track for each of the tracks, as release files carry them.
export function withSubtitles(path: string, tracks: Track[]): string {
  mkdirSync(dirname(path), { recursive: true });
  const folder = mkdtempSync(join(tmpdir(), "synthwaves-clip-"));
  const inputs = tracks.flatMap((track, at) => {
    const srt = join(folder, `${at}.srt`);
    writeFileSync(srt, `1\n00:00:00,000 --> 00:00:00,900\n${track.text}\n`);
    return ["-i", srt];
  });
  const metadata = tracks.flatMap(({ language, title }, at) => [
    ...(language === undefined ? [] : [`-metadata:s:s:${at}`, `language=${language}`]),
    ...(title === undefined ? [] : [`-metadata:s:s:${at}`, `title=${title}`]),
  ]);
  const picture = ["-f", "lavfi", "-i", "testsrc2=s=320x240:r=24:d=1", "-f", "lavfi", "-i", "sine=d=1"];
  const maps = ["-map", "0:v", "-map", "1:a", ...tracks.flatMap((_, at) => ["-map", `${at + 2}:s`])];
  ffmpeg(...picture, ...inputs, ...maps, ...H264, "-c:a", "aac", "-c:s", "srt", ...metadata, "-shortest", path);
  rmSync(folder, { recursive: true });
  return path;
}

export const detailsOf = (path: string) => videoDetails(execFileSync("ffprobe", probeArgs(path)).toString());

export const strategyOf = (path: string) => conversionStrategy(detailsOf(path));

// How the picture's pixels are stored: yuv420p is 8-bit, yuv420p10le is 10-bit.
export const pixelFormatOf = (path: string) =>
  execFileSync("ffprobe", [
    "-v",
    "error",
    "-select_streams",
    "v:0",
    "-show_entries",
    "stream=pix_fmt",
    "-of",
    "csv=p=0",
    path,
  ])
    .toString()
    .trim();

// A hash of one stream's packets: it changes when the stream is encoded again, not when it is copied.
export const streamHash = (path: string, type: "v" | "a") =>
  execFileSync("ffmpeg", ["-v", "error", "-i", path, "-map", `0:${type}:0`, "-c", "copy", "-f", "md5", "-"]).toString();

// A one-second song with the tags given (title, artist, album, date, track...).
export function song(path: string, tags: Record<string, string> = {}): string {
  mkdirSync(dirname(path), { recursive: true });
  const metadata = Object.entries(tags).flatMap(([name, value]) => ["-metadata", `${name}=${value}`]);
  ffmpeg("-f", "lavfi", "-i", "sine=d=1", ...metadata, path);
  return path;
}
