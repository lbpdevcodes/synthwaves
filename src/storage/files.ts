import { Buffer } from "node:buffer";

import { Hono, type Context } from "hono";
import { servedAs, type StoredBlob } from "./blobs";
import { md5Hex, putObject, R2, r2Code } from "./bucket";
import { partOf, wantedRange } from "./byte-range";
import { readMessage, signMessage } from "./signed-message";

// Links to files in storage, for a player, an <img> or an upload that can't send the visitor's sign-in.
// Each says what it is for and until when, signed, so whoever holds it can do that one thing until then.
// The bucket itself has no address: the Worker reads it and writes it.
interface Reading {
  for: "read";
  key: string;
  type: string;
  disposition: string;
}

export interface Upload {
  key: string;
  contentType: string;
  byteSize: number;
  checksum: string; // MD5 in base64
}

export interface UploadPart {
  key: string;
  uploadId: string;
  number: number;
  byteSize: number;
  checksum: string;
}

type Link = Reading | ({ for: "upload" } & Upload) | ({ for: "part" } & UploadPart);

const FIVE_MINUTES = 5 * 60;
const AN_HOUR = 60 * 60;

export interface FileUrlOptions {
  expiresIn?: number; // seconds the link works for
  disposition?: string; // only "attachment" changes anything
}

export const fileUrl = (
  env: Env,
  origin: string,
  blob: StoredBlob,
  { expiresIn = FIVE_MINUTES, disposition }: FileUrlOptions = {},
) => link(env, origin, { for: "read", key: blob.key, ...servedAs(blob, disposition) }, expiresIn);

export const uploadUrl = (env: Env, origin: string, upload: Upload) =>
  link(env, origin, { for: "upload", ...upload }, AN_HOUR);

export const partUrl = (env: Env, origin: string, part: UploadPart) =>
  link(env, origin, { for: "part", ...part }, AN_HOUR);

const link = async (env: Env, origin: string, what: Link, expiresIn: number) =>
  `${origin}/files/${await signMessage(env, { ...what, until: Math.floor(Date.now() / 1000) + expiresIn })}`;

// The link's contents, or null when it isn't one of ours, is for something else, or has run out.
async function opened<K extends Link["for"]>(c: Files, ...uses: K[]): Promise<Extract<Link, { for: K }> | null> {
  const found = (await readMessage(c.env, c.req.param("link") ?? "")) as (Link & { until: number }) | null;
  if (!found || !uses.includes(found.for as K) || found.until < Date.now() / 1000) return null;
  return found as unknown as Extract<Link, { for: K }>;
}

type Files = Context<{ Bindings: Env }>;
export const files = new Hono<{ Bindings: Env }>();

files.get("/:link", async (c) => {
  const file = await opened(c, "read");
  if (!file) return refused();
  return c.req.method === "HEAD" ? describe(c.env, file) : send(c.env, file, c.req.header("range"));
});

files.put("/:link", async (c) => {
  const upload = await opened(c, "upload", "part");
  if (!upload) return refused();
  const arrived = Number(c.req.header("content-length") ?? NaN);
  if (arrived !== upload.byteSize)
    return c.json({ error: `${arrived} bytes arrived, not the ${upload.byteSize} promised` }, 400);
  const body = c.req.raw.body ?? new Uint8Array();
  const etag = upload.for === "part" ? await storePart(c.env, upload, body) : await storeWhole(c.env, upload, body);
  if (etag === null) return c.json({ error: "the file that arrived doesn't match its checksum" }, 400);
  return c.body(null, 200, { etag: `"${etag}"` });
});

const refused = () => Response.json({ error: "This link has expired, or isn't valid." }, { status: 403 });

async function describe(env: Env, file: Reading): Promise<Response> {
  const object = await env.MEDIA.head(file.key);
  if (!object) return new Response(null, { status: 404 });
  return new Response(null, { headers: headersOf(file, object, object.size) });
}

async function send(env: Env, file: Reading, header: string | undefined): Promise<Response> {
  const range = wantedRange(header);
  try {
    const object = await env.MEDIA.get(file.key, range ? { range } : {});
    if (!object) return new Response(null, { status: 404 });
    if (!range) return new Response(object.body, { headers: headersOf(file, object, object.size) });
    const { first, last } = partOf(range, object.size);
    const headers = headersOf(file, object, last - first + 1);
    headers.set("content-range", `bytes ${first}-${last}/${object.size}`);
    return new Response(object.body, { status: 206, headers });
  } catch (error) {
    if (r2Code(error) !== R2.badRange) throw error;
    const size = (await env.MEDIA.head(file.key))?.size ?? "*";
    return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
  }
}

// The files share the app's address, so none may run there, whatever is in it.
const headersOf = (file: Reading, object: R2Object, length: number) =>
  new Headers({
    "content-type": file.type,
    "content-disposition": file.disposition,
    "content-length": String(length),
    "accept-ranges": "bytes",
    etag: object.httpEtag,
    "content-security-policy": "default-src 'none'; sandbox",
    "x-content-type-options": "nosniff",
  });

type Body = ReadableStream | Uint8Array;

// Each answers the tag storage gave the bytes, or null when they aren't the ones promised.
async function storeWhole(env: Env, upload: Upload, body: Body): Promise<string | null> {
  try {
    await putObject(env, upload.key, body, upload.contentType, upload.checksum);
    return md5Hex(upload.checksum);
  } catch (error) {
    if (r2Code(error) === R2.badChecksum) return null;
    throw error;
  }
}

// R2 checks no checksum for a part, so the Worker takes it as the part goes by. A damaged part stays in
// storage, but its tag is never handed out, so it can't be joined, and sending it again replaces it.
async function storePart(env: Env, part: UploadPart, body: Body): Promise<string | null> {
  const digest = new crypto.DigestStream("MD5");
  const [stored, summed] = new Response(body).body!.tee();
  const upload = env.MEDIA.resumeMultipartUpload(part.key, part.uploadId);
  const [{ etag }] = await Promise.all([
    upload.uploadPart(part.number, stored.pipeThrough(new FixedLengthStream(part.byteSize))),
    summed.pipeTo(digest),
  ]);
  return Buffer.from(await digest.digest).toString("base64") === part.checksum ? etag : null;
}
