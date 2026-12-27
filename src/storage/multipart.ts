import { deleteObject, R2, r2Code } from "./bucket";

// A blob's file sent in parts, each by the client to a link of its own (files.ts), then joined into the
// blob's key, so the blob reads as if it had come up in one PUT.

// What storage said when it refused a step.
export class MultipartError extends Error {}

export const PART_NUMBERS = { min: 1, max: 10_000 };

// Cloudflare takes at most 100 MB in one request on its Free and Pro plans.
export const LARGEST_REQUEST = 100_000_000;
export const PART_SIZE = 64 * 1024 * 1024;

export const startUpload = async (env: Env, key: string, contentType: string): Promise<string> =>
  (await refusable(env.MEDIA.createMultipartUpload(key, { httpMetadata: { contentType } }))).uploadId;

// The parts joined in part-number order, then the size storage holds, which must be the blob's; a file a
// client left short is deleted.
export async function completeUpload(
  env: Env,
  key: string,
  uploadId: string,
  parts: { number: number; etag: string }[],
  byteSize: number,
): Promise<void> {
  const listed = [...parts]
    .sort((a, b) => a.number - b.number)
    .map(({ number, etag }) => ({ partNumber: number, etag: etag.replaceAll('"', "") }));
  const { size } = await refusable(env.MEDIA.resumeMultipartUpload(key, uploadId).complete(listed));
  if (size === byteSize) return;
  await deleteObject(env, key);
  throw new MultipartError(`storage holds ${size} bytes of the ${byteSize} sent`);
}

// An upload storage no longer has is as thrown away as it gets.
export async function abortUpload(env: Env, key: string, uploadId: string): Promise<void> {
  try {
    await env.MEDIA.resumeMultipartUpload(key, uploadId).abort();
  } catch (error) {
    if (r2Code(error) !== R2.noSuchUpload) throw error;
  }
}

async function refusable<T>(step: Promise<T>): Promise<T> {
  try {
    return await step;
  } catch (error) {
    throw new MultipartError(`storage refused it: ${(error as Error).message}`, { cause: error });
  }
}
