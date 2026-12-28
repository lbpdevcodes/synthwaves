import { describe, expect, it } from "vitest";
import { conversionArgs, thumbnailArgs, videoDetails } from "../../../scripts/lib/video";

const PROBE = JSON.stringify({
  streams: [
    { codec_type: "subtitle", codec_name: "subrip" },
    { codec_type: "video", codec_name: "h264", width: 1920, height: 800, pix_fmt: "yuv420p" },
    { codec_type: "audio", codec_name: "dts", channels: 6, channel_layout: "5.1(side)" },
    { codec_type: "audio", codec_name: "aac", channels: 2 },
  ],
  format: { duration: "6120.533000", bit_rate: "9876543", format_name: "matroska,webm" },
});

describe("videoDetails, VideoMetadataExtractor's fields from ffprobe's JSON", () => {
  it("reads the first video and audio streams, and the bitrate in whole kilobits", () => {
    expect(videoDetails(PROBE)).toEqual({
      duration: 6120.533,
      width: 1920,
      height: 800,
      video_codec: "h264",
      pixel_format: "yuv420p",
      audio_codec: "dts",
      audio_channels: 6,
      audio_channel_layout: "5.1(side)",
      bitrate: 9876,
      container: "matroska,webm",
    });
  });

  it("is empty when ffprobe printed nothing", () => {
    expect(videoDetails("  \n")).toEqual({});
  });
});

describe("VideoConversionJob's ffmpeg arguments", () => {
  it("runs each conversion's own", () => {
    expect(conversionArgs("remux", "in.mkv", "out.mp4")).toEqual([
      "-y",
      "-i",
      "in.mkv",
      "-c",
      "copy",
      "-movflags",
      "+faststart",
      "out.mp4",
    ]);
    expect(conversionArgs("transcode_audio", "in.mkv", "out.mp4")).toEqual([
      "-y",
      "-i",
      "in.mkv",
      "-c:v",
      "copy",
      "-ac",
      "2",
      "-c:a",
      "aac",
      "-b:a",
      "128k",
      "-movflags",
      "+faststart",
      "out.mp4",
    ]);
    expect(conversionArgs("full", "in.avi", "out.mp4")).toEqual([
      "-y",
      "-i",
      "in.avi",
      "-c:v",
      "libx264",
      "-preset",
      "medium",
      "-crf",
      "23",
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
      "out.mp4",
    ]);
  });

  it("seeks the thumbnail a tenth in, to two places, as Ruby writes a Float, else one second", () => {
    expect(thumbnailArgs("in.mp4", "t.jpg", 6120.533)).toEqual([
      "-y",
      "-ss",
      "612.05",
      "-i",
      "in.mp4",
      "-vframes",
      "1",
      "-vf",
      "scale=640:-1",
      "t.jpg",
    ]);
    expect(thumbnailArgs("in.mp4", "t.jpg", 50)[2]).toBe("5.0");
    expect(thumbnailArgs("in.mp4", "t.jpg", undefined)[2]).toBe("1");
  });
});
