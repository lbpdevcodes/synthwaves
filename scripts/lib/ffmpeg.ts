// The ffmpeg commands the Rails jobs run, argument for argument, and the parsing of their output.

// LoudnessAnalyzer: the loudnorm filter's analysis pass, toward -14 LUFS under a -1 dBTP ceiling.
const TARGET_LUFS = -14.0;
const TRUE_PEAK_CEILING_DB = -1.0;

export const loudnessArgs = (path: string): string[] => [
  "-hide_banner",
  "-nostats",
  "-i",
  path,
  "-af",
  "loudnorm=I=-14.0:TP=-1.0:print_format=json",
  "-f",
  "null",
  "-",
];

export interface Loudness {
  integrated_lufs: number;
  true_peak_db: number;
  gain_db: number;
}

// loudnorm prints its measurements as the last JSON object on stderr. The gain reaches the target or
// the peak ceiling, whichever is lower, to two places.
export function parseLoudness(stderr: string): Loudness {
  const json = stderr.match(/\{[^{}]*\}/g)?.at(-1);
  if (!json) throw new Error("no loudnorm measurements in ffmpeg output");
  let values: Record<string, unknown>;
  try {
    values = JSON.parse(json) as Record<string, unknown>;
  } catch (error) {
    throw new Error(`unparseable loudnorm output: ${(error as Error).message}`, { cause: error });
  }
  const integrated = rubyFloat(values.input_i, "input_i");
  const peak = rubyFloat(values.input_tp, "input_tp");
  return {
    integrated_lufs: integrated,
    true_peak_db: peak,
    gain_db: roundHalfAway(Math.min(TARGET_LUFS - integrated, TRUE_PEAK_CEILING_DB - peak), 2),
  };
}

// AudioConversionJob: LAME's variable bit rate at its best quality.
export const mp3Args = (input: string, output: string): string[] => [
  "-y",
  "-i",
  input,
  "-codec:a",
  "libmp3lame",
  "-q:a",
  "0",
  output,
];

// AudioConversionJob#probe_duration, for a converted file whose tags give no duration.
export const durationArgs = (path: string): string[] => [
  "-v",
  "quiet",
  "-show_entries",
  "format=duration",
  "-of",
  "csv=p=0",
  path,
];

// Kernel#Float: a number written out, never "-inf" or an empty string.
function rubyFloat(value: unknown, key: string): number {
  if (value === undefined) throw new Error(`unparseable loudnorm output: key not found: "${key}"`);
  const text = String(value).trim();
  const number = /^[-+]?(\d+(\.\d+)?|\.\d+)([eE][-+]?\d+)?$/.test(text) ? Number(text) : NaN;
  if (Number.isNaN(number)) throw new Error(`unparseable loudnorm output: invalid value for Float(): "${text}"`);
  return number;
}

// Float#round, which rounds a half away from zero.
export function roundHalfAway(value: number, places: number): number {
  const scale = 10 ** places;
  return (Math.sign(value) * Math.round(Math.abs(value) * scale)) / scale;
}
