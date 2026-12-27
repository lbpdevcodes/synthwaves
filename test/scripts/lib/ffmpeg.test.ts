import { describe, expect, it } from "vitest";
import { loudnessArgs, mp3Args, parseLoudness } from "../../../scripts/lib/ffmpeg";

// What ffmpeg's loudnorm analysis pass prints on stderr: log lines, then its measurements as JSON.
const LOUDNORM = `[Parsed_loudnorm_0 @ 0x600] 
{
	"input_i" : "-9.87",
	"input_tp" : "0.42",
	"input_lra" : "5.10",
	"input_thresh" : "-20.02",
	"output_i" : "-14.01",
	"output_tp" : "-1.00",
	"normalization_type" : "dynamic",
	"target_offset" : "0.01"
}
`;

describe("the loudness pass", () => {
  it("runs LoudnessAnalyzer's loudnorm analysis, toward -14 LUFS under a -1 dBTP ceiling", () => {
    expect(loudnessArgs("/tmp/in.mp3")).toEqual([
      "-hide_banner",
      "-nostats",
      "-i",
      "/tmp/in.mp3",
      "-af",
      "loudnorm=I=-14.0:TP=-1.0:print_format=json",
      "-f",
      "null",
      "-",
    ]);
  });

  it("reads the last JSON object, and gains toward the target or the ceiling, whichever is lower", () => {
    expect(parseLoudness(`{"stray": 1}\n${LOUDNORM}`)).toEqual({
      integrated_lufs: -9.87,
      true_peak_db: 0.42,
      gain_db: -4.13,
    });
  });

  it("gains a quiet file up to the target when its peak allows", () => {
    const quiet = LOUDNORM.replace('"-9.87"', '"-20.5"').replace('"0.42"', '"-9.0"');

    expect(parseLoudness(quiet).gain_db).toBe(6.5);
  });

  it("refuses output with no measurements, naming the problem", () => {
    expect(() => parseLoudness("Invalid data found when processing input")).toThrow(
      "no loudnorm measurements in ffmpeg output",
    );
    expect(() => parseLoudness('{"input_i" : "-inf", "input_tp" : "x"}')).toThrow(/unparseable loudnorm output/);
  });
});

describe("the MP3 conversion", () => {
  it("runs AudioConversionJob's LAME VBR at its best quality", () => {
    expect(mp3Args("/tmp/in.wav", "/tmp/in.wav.mp3")).toEqual([
      "-y",
      "-i",
      "/tmp/in.wav",
      "-codec:a",
      "libmp3lame",
      "-q:a",
      "0",
      "/tmp/in.wav.mp3",
    ]);
  });
});
