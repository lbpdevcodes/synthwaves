import type { Scalar } from "../rest/rails-params";

// What ffprobe says about a file, as bin/import_video sends it.
export interface VideoMetadata {
  video_codec?: Scalar;
  audio_codec?: Scalar;
  container?: Scalar;
  audio_channels?: number | null;
}

const MP4_CONTAINERS = ["mov,mp4,m4a,3gp,3g2,mj2", "mp4", "m4v"];

// VideoConversionStrategy.for: what VideoConversionJob would do to the file. "none" plays as it is.
export function conversionStrategy(metadata: VideoMetadata): "none" | "remux" | "transcode_audio" | "full" {
  if (metadata.video_codec === undefined || metadata.video_codec === null || metadata.video_codec === false) {
    return "full";
  }
  const h264 = metadata.video_codec === "h264";
  const aac = typeof metadata.audio_codec === "string" && metadata.audio_codec.includes("aac");
  const container = metadata.container;
  const mp4 = typeof container === "string" && MP4_CONTAINERS.some((name) => container.includes(name));
  const normalizeAudio = (metadata.audio_channels ?? 0) > 2;
  if (h264 && aac && mp4 && !normalizeAudio) return "none";
  if (h264 && aac && !normalizeAudio) return "remux";
  return h264 ? "transcode_audio" : "full";
}
