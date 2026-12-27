import type { Readable } from "node:stream";
import { URL } from "node:url";
import type { Connection } from "./connection.ts";
import { ScriptError } from "./errors.ts";

export interface PresignedPut {
  url: string;
  headers: Record<string, string>;
}

// Storage answers only once the whole body is in, and may take a while to confirm a large one.
const QUIET_MS = 600_000;

// PUTs bytes to a presigned storage URL as they come off the disk, saying how many have gone. Answers
// the ETag storage gave them.
export async function putToStorage(
  connection: Connection,
  { url, headers }: PresignedPut,
  bytes: Readable,
  byteSize: number,
  sent: (total: number) => void,
): Promise<string> {
  let total = 0;
  bytes.on("data", (chunk: Buffer) => sent((total += chunk.length)));
  const answer = await connection.deliver(new URL(url), {
    method: "PUT",
    headers: { ...headers, "content-length": String(byteSize) },
    body: bytes,
    quietMs: QUIET_MS,
  });
  if (answer.ok) return answer.headers.etag ?? "";
  throw new ScriptError(`storage rejected the upload (${answer.status}): ${reasonIn(answer.text)}`);
}

// S3-style storage explains a refusal in XML: <Code> and <Message>.
function reasonIn(xml: string): string {
  const found = [/<Code>(.*?)<\/Code>/.exec(xml)?.[1], /<Message>(.*?)<\/Message>/.exec(xml)?.[1]];
  return found.filter((detail) => detail !== undefined).join(": ") || "no details";
}
