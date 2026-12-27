import { AwsClient } from "aws4fetch";

// Writes to the bucket, signed (SigV4, S3) with the Worker's key, at the key reads use:
// <STORAGE_PREFIX>/<blob key>, or the key alone. Active Storage's S3 service sends the same headers.
export async function putObject(env: Env, key: string, bytes: Uint8Array, contentType: string, checksum: string) {
  await send(env, key, {
    method: "PUT",
    body: bytes,
    headers: { "content-type": contentType, "content-md5": checksum },
  });
}

export async function deleteObject(env: Env, key: string) {
  await send(env, key, { method: "DELETE" });
}

async function send(env: Env, key: string, init: RequestInit) {
  const response = await bucketClient(env).fetch(objectUrl(env, key), init);
  if (!response.ok) throw new Error(`the bucket answered ${response.status} to ${init.method} ${key}`);
}

// The Worker's key, signing for the bucket (SigV4, S3). Its fetch retries a 5xx, as the AWS SDK does.
export const bucketClient = (env: Env) =>
  new AwsClient({
    accessKeyId: env.STORAGE_ACCESS_KEY_ID,
    secretAccessKey: env.STORAGE_SECRET_ACCESS_KEY,
    service: "s3",
    region: env.STORAGE_REGION,
  });

// A key's path in the bucket: under STORAGE_PREFIX, or at the root when there is none, as in R2's
// synthwaves bucket.
const objectPath = (env: Env, key: string) => (env.STORAGE_PREFIX ? `${env.STORAGE_PREFIX}/${key}` : key);

// A blob's object in the bucket itself: what a presigned GET names.
export const bucketObjectUrl = (env: Env, key: string) =>
  `https://${env.STORAGE_BUCKET}.${new URL(env.STORAGE_ENDPOINT).host}/${objectPath(env, key)}`;

// Where a blob's object lives: the parity server's stand-in when one is set, else the bucket itself.
export const objectUrl = (env: Env, key: string) =>
  env.STORAGE_UPLOAD_ENDPOINT
    ? `${env.STORAGE_UPLOAD_ENDPOINT}/${env.STORAGE_BUCKET}/${objectPath(env, key)}`
    : bucketObjectUrl(env, key);

// An hour-long GET for someone else to fetch: the Mac worker downloading a file it works on.
export async function presignedGet(env: Env, key: string): Promise<string> {
  const unsigned = new URL(objectUrl(env, key));
  unsigned.searchParams.set("X-Amz-Expires", "3600");
  const signed = await bucketClient(env).sign(unsigned.toString(), { method: "GET", aws: { signQuery: true } });
  return signed.url;
}

// A five-minute PUT for someone else to send (url_for_direct_upload, and the presigner's upload_part):
// signed in the query, with these headers among those signed, so storage refuses any other type, size
// or bytes.
export async function presignedPut(env: Env, url: URL, headers: Record<string, string>): Promise<string> {
  const unsigned = new URL(url);
  unsigned.searchParams.set("X-Amz-Expires", "300");
  const signed = await bucketClient(env).sign(unsigned.toString(), {
    method: "PUT",
    headers,
    aws: { signQuery: true, allHeaders: true },
  });
  return signed.url;
}
