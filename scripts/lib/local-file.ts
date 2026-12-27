import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import type { Readable } from "node:stream";

// A file to upload: where it is, what to call it, and its size and MD5 (base64), as storage checks them.
export interface LocalFile {
  path: string;
  filename: string;
  contentType: string;
  byteSize: number;
  checksum: string;
}

// One stretch of a file, in bytes.
export interface Stretch {
  offset: number;
  byteSize: number;
}

export async function localFile(path: string, filename: string, contentType: string): Promise<LocalFile> {
  const { size } = await stat(path);
  return { path, filename, contentType, byteSize: size, checksum: await checksumOf(createReadStream(path)) };
}

// The stretch, streamed from disk. createReadStream's end is the last byte read, not one past it.
export const openStretch = (file: LocalFile, { offset, byteSize }: Stretch): Readable =>
  createReadStream(file.path, { start: offset, end: offset + byteSize - 1 });

export async function checksumOf(bytes: Readable): Promise<string> {
  const md5 = createHash("md5");
  for await (const chunk of bytes) md5.update(chunk as Buffer);
  return md5.digest("base64");
}

// The file as both upload endpoints ask for it.
export const described = (file: LocalFile) => ({
  filename: file.filename,
  byte_size: file.byteSize,
  checksum: file.checksum,
  content_type: file.contentType,
});
