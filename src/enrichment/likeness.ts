// The matchers' shared scores (MusicBrainzMatcherService, AppleMusicMatcherService).

// normalize: lower case, letters, digits and Ruby's \s only, spaces squeezed.
export const normalize = (text: string | null) =>
  (text ?? "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N} \t\r\n\f\v]/gu, "")
    .replace(/[ \t\r\n\f\v]+/g, " ")
    .trim();

// 1 for the same words, 0.8 when one holds the other, else 0.
export function likeness(ours: string, theirs: string | null): number {
  const a = normalize(ours);
  const b = normalize(theirs);
  if (a === b) return 1.0;
  return b.includes(a) || a.includes(b) ? 0.8 : 0.0;
}

// 1 within 3 s, 0.5 within 10 s, else 0; 0.5 when either length is unknown.
export function lengthLikeness(seconds: number | null, theirMs: number | null): number {
  if (seconds === null || theirMs === null) return 0.5;
  const diff = Math.abs(seconds * 1000 - theirMs);
  return diff < 3000 ? 1.0 : diff < 10_000 ? 0.5 : 0.0;
}
