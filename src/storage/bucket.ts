import { Buffer } from "node:buffer";

// The library's files, in the R2 bucket bound as MEDIA: each at the root, named by its blob's key.
export async function putObject(
  env: Env,
  key: string,
  bytes: Uint8Array | ReadableStream,
  contentType: string,
  checksum: string,
): Promise<void> {
  await env.MEDIA.put(key, bytes, { httpMetadata: { contentType }, md5: md5Hex(checksum) });
}

export const deleteObject = (env: Env, key: string): Promise<void> => env.MEDIA.delete(key);

// A blob's checksum is its MD5 in base64, and R2 takes one in hex.
export const md5Hex = (checksum: string) => Buffer.from(checksum, "base64").toString("hex");

// The number R2 gives an error, which it puts at the end of the message: "… does not exist. (10024)".
export const r2Code = (error: unknown) => Number(/\((\d+)\)$/.exec((error as Error).message)?.[1]);
export const R2 = { noSuchUpload: 10024, badRange: 10039, badChecksum: 10037 };
