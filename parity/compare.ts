// Decides whether a case holds: Rails answered as the case expects, and the Worker answered the same.
import { DatabaseSync } from "node:sqlite";
import { isSubsonic, type Answer } from "./client.ts";
import type { ParityCase } from "./requests.ts";

export function problemWith(c: ParityCase, rails: Answer, worker: Answer): string | null {
  const problem = railsProblem(c, rails);
  if (problem) return problem;
  if (c.compare === "count") return countDifference(rails, worker);
  if (c.compare === "status")
    return rails.status === worker.status ? null : `status: rails ${rails.status} | worker ${worker.status}`;
  if (c.compare === "blob" && rails.status === 302) return blobDifference(rails, worker);
  return difference(rails, worker);
}

// Rails redirects to its own blob or representation URL, whose signed id carries the blob id; the
// Worker redirects to the bucket, naming the blob's key. Both must name the same blob.
function blobDifference(rails: Answer, worker: Answer): string | null {
  if (rails.status !== worker.status || rails.type !== worker.type) return difference(rails, worker);
  const railsKey = blobKey(railsBlobId(rails.location ?? ""));
  const workerKey = new URL(worker.location ?? "http://none/").pathname.split("/").at(-1);
  return railsKey === workerKey ? null : `blob: rails ${railsKey} | worker ${workerKey}`;
}

// "/rails/active_storage/(blobs|representations)/redirect/<base64 message>--<digest>/...": the
// message is {"_rails":{"data":<blob id>,"pur":"blob_id"}}.
function railsBlobId(location: string): number {
  const signed = /\/redirect\/([^/]+)--/.exec(new URL(location).pathname)?.[1];
  if (!signed) throw new Error(`not a blob URL: ${location}`);
  return (JSON.parse(Buffer.from(decodeURIComponent(signed), "base64").toString()) as { _rails: { data: number } })
    ._rails.data;
}

let blobs: DatabaseSync | undefined;

function blobKey(id: number): string | undefined {
  blobs ??= new DatabaseSync("tmp/parity/rails.sqlite3", { readOnly: true });
  return (blobs.prepare("SELECT key FROM active_storage_blobs WHERE id = ?").get(id) as { key: string } | undefined)
    ?.key;
}

// For random answers: the same status and content type, and lists of the same sizes.
function countDifference(rails: Answer, worker: Answer): string | null {
  if (rails.status !== worker.status || rails.type !== worker.type) return difference(rails, worker);
  return valueDifference(sizes(JSON.parse(rails.body)), sizes(JSON.parse(worker.body)), "$");
}

const sizes = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.length;
  if (!isObject(value)) return typeof value;
  return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, sizes(inner)]));
};

// Two servers failing alike is no evidence of parity, so a case passes only when Rails
// answered as the case expects: ok, unless the case is about an error.
function railsProblem(c: ParityCase, rails: Answer): string | null {
  const ok = rails.status < 400 && (!isSubsonic(c) || subsonicOk(rails));
  if (c.expect === "either" || ok === (c.expect !== "error")) return null;
  return `rails answered ${ok ? "ok" : "an error"}, the case expects ${c.expect ?? "ok"}: ${rails.status} ${rails.body.slice(0, 160)}`;
}

// A file (a WebVTT subtitle) is a success: Subsonic errors always come in the envelope.
function subsonicOk(answer: Answer): boolean {
  if (answer.type.includes("json")) return answer.body.includes('"status":"ok"');
  if (!answer.type.includes("xml")) return true;
  return /<subsonic-response[^>]* status="ok"/.test(answer.body);
}

function difference(rails: Answer, worker: Answer): string | null {
  if (rails.status !== worker.status) return `status: rails ${rails.status} | worker ${worker.status}`;
  if (rails.type !== worker.type) return `content-type: rails ${rails.type} | worker ${worker.type}`;
  if (rails.location !== worker.location) return `location: rails ${rails.location} | worker ${worker.location}`;
  if (rails.type.includes("json")) return jsonDifference(blobUrls(rails.body), blobUrls(worker.body));
  return textDifference(rails.body, worker.body);
}

// url_for(attachment) on either server: Rails' host and signature differ from the Worker's, but both
// sign the message {"_rails":{"data":<blob id>,...}}, so a URL reads as blob:<id>/<filename>.
export const blobUrls = (body: string) =>
  body.replace(
    /https?:\/\/[^/"]+\/rails\/active_storage\/blobs\/redirect\/([^/"]+)--[0-9a-f]+\/([^"]*)/g,
    (_, message: string, filename: string) => {
      const base64 = decodeURIComponent(message).replace(/-/g, "+").replace(/_/g, "/");
      const data = (JSON.parse(Buffer.from(base64, "base64").toString()) as { _rails: { data: number } })._rails.data;
      return `blob:${data}/${filename}`;
    },
  );

function jsonDifference(rails: string, worker: string): string | null {
  try {
    return valueDifference(JSON.parse(rails), JSON.parse(worker), "$");
  } catch {
    return textDifference(rails, worker);
  }
}

function valueDifference(a: unknown, b: unknown, path: string): string | null {
  if (isObject(a) && isObject(b) && Array.isArray(a) === Array.isArray(b)) {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const found = valueDifference(a[key], b[key], `${path}.${key}`);
      if (found) return found;
    }
    return null;
  }
  if (JSON.stringify(a) === JSON.stringify(b)) return null;
  return `${path}: rails ${JSON.stringify(a)?.slice(0, 120)} | worker ${JSON.stringify(b)?.slice(0, 120)}`;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

function textDifference(a: string, b: string): string | null {
  if (a === b) return null;
  let i = 0;
  while (a[i] === b[i]) i++;
  const around = (text: string) => JSON.stringify(text.slice(Math.max(0, i - 40), i + 60));
  return `at char ${i}: rails …${around(a)} | worker …${around(b)}`;
}
