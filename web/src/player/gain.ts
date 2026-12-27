// Rails' player without the EQ: a track's loudness gain (toward -14 LUFS) only ever lowers the volume,
// since an <audio> element can't play above 1.
export function volumeFor(gainDb: number | null, sliderVolume: number): number {
  return sliderVolume * 10 ** (Math.min(gainDb ?? 0, 0) / 20);
}
