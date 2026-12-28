import type { Scalar } from "../rest/rails-params";

// What ffprobe says about a file, as bin/import_video sends it.
export interface VideoMetadata {
  video_codec?: Scalar;
  pixel_format?: Scalar;
  audio_codec?: Scalar;
  container?: Scalar;
  audio_channels?: number | null;
}

// 8-bit 4:2:0, the only H.264 an Apple TV decodes. It plays any other's sound with no picture.
const PLAYS_EVERYWHERE = ["yuv420p", "yuvj420p"];

const MP4_CONTAINERS = ["mov,mp4,m4a,3gp,3g2,mj2", "mp4", "m4v"];

// VideoConversionStrategy.for: what VideoConversionJob would do to the file. "none" plays as it is.
// Unlike Rails, it converts H.264 an Apple TV can't show. A client that names no pixel format is trusted.
export function conversionStrategy(metadata: VideoMetadata): "none" | "remux" | "transcode_audio" | "full" {
  if (metadata.video_codec === undefined || metadata.video_codec === null || metadata.video_codec === false) {
    return "full";
  }
  const shown = metadata.pixel_format == null || PLAYS_EVERYWHERE.includes(String(metadata.pixel_format));
  const h264 = metadata.video_codec === "h264" && shown;
  const aac = typeof metadata.audio_codec === "string" && metadata.audio_codec.includes("aac");
  const container = metadata.container;
  const mp4 = typeof container === "string" && MP4_CONTAINERS.some((name) => container.includes(name));
  const normalizeAudio = (metadata.audio_channels ?? 0) > 2;
  if (h264 && aac && mp4 && !normalizeAudio) return "none";
  if (h264 && aac && !normalizeAudio) return "remux";
  return h264 ? "transcode_audio" : "full";
}
