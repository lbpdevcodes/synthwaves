export type ByteRange = { offset: number; length?: number } | { suffix: number };

// The one part of a file a Range header asks for. Null for no header, one that makes no sense, or
// several parts at once: a server may answer any of those with the whole file.
export function wantedRange(header: string | undefined): ByteRange | null {
  const [, first, last] = /^bytes=(\d*)-(\d*)$/.exec(header ?? "") ?? [];
  if (!first) return Number(last) > 0 ? { suffix: Number(last) } : null;
  if (!last) return { offset: Number(first) };
  const length = Number(last) - Number(first) + 1;
  return length > 0 ? { offset: Number(first), length } : null;
}

// The first and last bytes that part covers in a file of this size.
export function partOf(range: ByteRange, size: number): { first: number; last: number } {
  if ("suffix" in range) return { first: Math.max(size - range.suffix, 0), last: size - 1 };
  const { offset, length = size } = range;
  return { first: offset, last: Math.min(offset + length, size) - 1 };
}
