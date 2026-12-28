// VideoConversionJob's commands, with an 8-bit picture besides, and VideoMetadataExtractor's reading of ffprobe.
import { roundHalfAway } from "./ffmpeg.ts";

export type Strategy = "remux" | "transcode_audio" | "full";

export interface VideoDetails {
  duration?: number;
  width?: number;
  height?: number;
  video_codec?: string;
  pixel_format?: string;
  audio_codec?: string;
  audio_channels?: number;
  audio_channel_layout?: string;
  bitrate?: number;
  container?: string;
}

// VideoMetadataExtractor: ffprobe -v quiet, so a file it can't read prints nothing.
export const probeArgs = (path: string): string[] => [
  "-v",
  "quiet",
  "-print_format",
  "json",
  "-show_format",
  "-show_streams",
  path,
];

interface Stream {
  codec_type?: string;
  codec_name?: string;
  pix_fmt?: string;
  width?: number;
  height?: number;
  channels?: number;
  channel_layout?: string;
}

export function videoDetails(output: string): VideoDetails {
  if (output.trim() === "") return {};
  const data = JSON.parse(output) as { streams?: Stream[]; format?: Record<string, string | undefined> };
  const video = data.streams?.find((stream) => stream.codec_type === "video");
  const audio = data.streams?.find((stream) => stream.codec_type === "audio");
  const format = data.format ?? {};
  const details: VideoDetails = {
    duration: format.duration === undefined ? undefined : Number.parseFloat(format.duration),
    width: video?.width,
    height: video?.height,
    video_codec: video?.codec_name,
    pixel_format: video?.pix_fmt,
    audio_codec: audio?.codec_name,
    audio_channels: audio?.channels,
    audio_channel_layout: audio?.channel_layout,
    // to_i / 1000: whole kilobits.
    bitrate: format.bit_rate === undefined ? undefined : Math.trunc(Number.parseInt(format.bit_rate, 10) / 1000),
    container: format.format_name,
  };
  return Object.fromEntries(Object.entries(details).filter(([, value]) => value !== undefined)) as VideoDetails;
}

const ARGS: Record<Strategy, string[]> = {
  remux: ["-c", "copy", "-movflags", "+faststart"],
  transcode_audio: ["-c:v", "copy", "-ac", "2", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart"],
  full: [
    "-c:v",
    "libx264",
    "-preset",
    "medium",
    "-crf",
    "23",
    // Else libx264 keeps a 10-bit source's depth, and an Apple TV plays the sound with no picture.
    "-pix_fmt",
    "yuv420p",
    "-ac",
    "2",
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    "-movflags",
    "+faststart",
    "-vf",
    "scale='min(1920,iw)':'min(1080,ih)':force_original_aspect_ratio=decrease",
  ],
};

export const conversionArgs = (strategy: Strategy, input: string, output: string): string[] => [
  "-y",
  "-i",
  input,
  ...ARGS[strategy],
  output,
];

// generate_thumbnail: -ss before -i, a tenth of the way in (Float#round(2), written as Float#to_s
// writes it), else one second.
export function thumbnailArgs(input: string, output: string, duration: number | undefined): string[] {
  const seek = duration ? rubyFloat(roundHalfAway(duration * 0.1, 2)) : "1";
  return ["-y", "-ss", seek, "-i", input, "-vframes", "1", "-vf", "scale=640:-1", output];
}

const rubyFloat = (value: number) => (Number.isInteger(value) ? `${value}.0` : String(value));
