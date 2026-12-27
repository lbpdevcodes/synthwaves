import { AwsClient } from "aws4fetch";

export interface PresignOptions {
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  now: Date;
  expiresIn: number; // seconds
}

// A GET signed in the query string (SigV4, S3, unsigned payload): anyone holding the URL can fetch the
// object until it expires. bucket.ts signs the writes.
export async function presign(url: URL, options: PresignOptions): Promise<URL> {
  const client = new AwsClient({
    accessKeyId: options.accessKeyId,
    secretAccessKey: options.secretAccessKey,
    service: "s3",
    region: options.region,
  });
  const unsigned = new URL(url);
  unsigned.searchParams.set("X-Amz-Expires", String(options.expiresIn));
  const datetime = options.now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const signed = await client.sign(unsigned.toString(), { method: "GET", aws: { signQuery: true, datetime } });
  return new URL(signed.url);
}
