import { bucketClient, deleteObject, objectUrl, presignedPut } from "./bucket";

// MultipartDirectUpload's calls to storage: a blob's file sent in parts, each by the client straight to
// a presigned URL, then joined into the blob's key, so the blob reads as if it had come up in one PUT.

// What storage said when it refused a step, as the AWS SDK names it: "storage refused it (Code): Message".
export class MultipartError extends Error {}

export const PART_NUMBERS = { min: 1, max: 10_000 };
const PART_SIZE = 100 * 1024 * 1024;

// The part size for a file: 100 MiB, more when that would need over 10,000 parts.
export const partSizeFor = (byteSize: number) => Math.max(PART_SIZE, Math.ceil(byteSize / PART_NUMBERS.max));

// CreateMultipartUpload, with the type and disposition a single PUT sends. Answers the upload id.
export async function startUpload(env: Env, key: string, headers: Record<string, string>): Promise<string> {
  const url = new URL(objectUrl(env, key));
  url.searchParams.set("uploads", "");
  const body = await answered(await bucketClient(env).fetch(url.toString(), { method: "POST", headers }));
  return /<UploadId>([^<]*)<\/UploadId>/.exec(body)![1]!;
}

// A part's URL, signing its size and checksum.
export function partUrl(env: Env, key: string, uploadId: string, number: number, size: string, checksum: string) {
  const url = new URL(objectUrl(env, key));
  url.searchParams.set("partNumber", String(number));
  url.searchParams.set("uploadId", uploadId);
  return presignedPut(env, url, { "content-md5": checksum, "content-length": size });
}

// CompleteMultipartUpload over the parts in part-number order, then the size storage holds, which must
// be the blob's; a file a client left short is deleted.
export async function completeUpload(
  env: Env,
  key: string,
  uploadId: string,
  parts: { number: number; etag: string }[],
  byteSize: number,
): Promise<void> {
  const url = new URL(objectUrl(env, key));
  url.searchParams.set("uploadId", uploadId);
  const listed = [...parts]
    .sort((a, b) => a.number - b.number)
    .map((part) => `<Part><ETag>${escaped(part.etag)}</ETag><PartNumber>${part.number}</PartNumber></Part>`)
    .join("");
  const body = `<CompleteMultipartUpload xmlns="http://s3.amazonaws.com/doc/2006-03-01/">${listed}</CompleteMultipartUpload>`;
  // Storage can answer 200 and still refuse, in the body.
  await answered(await bucketClient(env).fetch(url.toString(), { method: "POST", body }));
  const head = await bucketClient(env).fetch(objectUrl(env, key), { method: "HEAD" });
  await answered(head);
  const stored = Number(head.headers.get("content-length"));
  if (stored === byteSize) return;
  await deleteObject(env, key);
  throw new MultipartError(`storage holds ${stored} bytes of the ${byteSize} sent`);
}

// AbortMultipartUpload. An upload storage no longer has is as thrown away as it gets; any other refusal
// is the AWS SDK's error, which nothing rescues.
export async function abortUpload(env: Env, key: string, uploadId: string): Promise<void> {
  const url = new URL(objectUrl(env, key));
  url.searchParams.set("uploadId", uploadId);
  const response = await bucketClient(env).fetch(url.toString(), { method: "DELETE" });
  if (response.ok) return;
  const body = await response.text();
  if (codeOf(body) === "NoSuchUpload") return;
  throw new Error(`the bucket answered ${response.status} to an abort`);
}

async function answered(response: Response): Promise<string> {
  const body = response.status === 204 ? "" : await response.text();
  if (response.ok && !body.includes("<Error>")) return body;
  const code = codeOf(body) ?? (response.status === 404 ? "NotFound" : `Http${response.status}Error`);
  const message = /<Message>([^<]*)<\/Message>/.exec(body)?.[1] ?? "";
  throw new MultipartError(`storage refused it (${code}): ${message}`);
}

const codeOf = (body: string) => /<Code>([^<]*)<\/Code>/.exec(body)?.[1];

const escaped = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
