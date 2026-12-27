// A stand-in for the storage bucket: the Worker's signed PUTs and DELETEs to the bucket's host land in a
// map, by path, and every other request goes out as usual. The tests and the Worker share an isolate,
// so spying on fetch catches the Worker's own requests. A request to another host goes to `elsewhere`
// first (a fake YouTube), and out as usual when that answers null.
//
// It also takes an upload in parts as S3 does: POST ?uploads starts one, PUT ?partNumber=&uploadId=
// stores a part, POST ?uploadId= joins the parts its XML lists into the object, and DELETE ?uploadId=
// throws them away. GET answers an object (a Range of it), and HEAD its size.
import { env } from "cloudflare:test";
import { vi } from "vitest";

export interface StoredObject {
  bytes: Uint8Array;
  headers: Headers;
}

interface Refusal {
  status: number;
  code: string;
  message: string;
}

interface Upload {
  headers: Headers;
  parts: Map<number, Uint8Array>;
}

const xml = (body: string, status = 200) =>
  new Response(`<?xml version="1.0" encoding="UTF-8"?>\n${body}`, {
    status,
    headers: { "content-type": "application/xml" },
  });
const error = ({ status, code, message }: Refusal) =>
  xml(`<Error><Code>${code}</Code><Message>${message}</Message><RequestId>fake</RequestId></Error>`, status);
const NO_SUCH_KEY = { status: 404, code: "NoSuchKey", message: "The specified key does not exist." };
const NO_SUCH_UPLOAD = { status: 404, code: "NoSuchUpload", message: "The specified upload does not exist." };

export function fakeBucket(elsewhere?: (request: Request) => Promise<Response | null>) {
  const objects = new Map<string, StoredObject>();
  const uploads = new Map<string, Upload>();
  const requests: { method: string; path: string }[] = [];
  const host = `${env.STORAGE_BUCKET}.${new URL(env.STORAGE_ENDPOINT).host}`;
  const refusals: Refusal[] = [];
  const realFetch = globalThis.fetch;

  async function inParts(request: Request, url: URL, path: string): Promise<Response> {
    const id = url.searchParams.get("uploadId")!;
    const upload = uploads.get(id);
    if (!upload) return error(NO_SUCH_UPLOAD);
    if (request.method === "PUT") {
      const number = Number(url.searchParams.get("partNumber"));
      upload.parts.set(number, new Uint8Array(await request.arrayBuffer()));
      return new Response(null, { headers: { etag: `"etag-${number}"` } });
    }
    uploads.delete(id);
    if (request.method === "DELETE") return new Response(null, { status: 204 });
    const listed = [...(await request.text()).matchAll(/<PartNumber>(\d+)<\/PartNumber>/g)].map(([, n]) => Number(n));
    const bytes = listed.flatMap((number) => [...(upload.parts.get(number) ?? [])]);
    objects.set(path, { bytes: new Uint8Array(bytes), headers: upload.headers });
    return xml(
      `<CompleteMultipartUploadResult><Key>${path}</Key><ETag>"joined"</ETag></CompleteMultipartUploadResult>`,
    );
  }

  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (url.host !== host) return (await elsewhere?.(request)) ?? realFetch(input, init);
    const path = decodeURIComponent(url.pathname);
    requests.push({ method: request.method, path });
    const refusal = refusals.shift();
    if (refusal) return error(refusal);
    if (request.method === "POST" && url.searchParams.has("uploads")) {
      const id = `upload-${uploads.size + 1}`;
      uploads.set(id, { headers: request.headers, parts: new Map() });
      return xml(
        `<InitiateMultipartUploadResult><Key>${path}</Key><UploadId>${id}</UploadId></InitiateMultipartUploadResult>`,
      );
    }
    if (url.searchParams.has("uploadId")) return inParts(request, url, path);
    if (request.method === "GET") {
      const object = objects.get(path);
      if (!object) return error(NO_SUCH_KEY);
      const range = /^bytes=(\d+)-(\d+)$/.exec(request.headers.get("range") ?? "");
      const bytes = range ? object.bytes.slice(Number(range[1]), Number(range[2]) + 1) : object.bytes;
      return new Response(bytes, { status: range ? 206 : 200 });
    }
    if (request.method === "HEAD") {
      const object = objects.get(path);
      return new Response(null, {
        status: object ? 200 : 404,
        headers: object ? { "content-length": String(object.bytes.length) } : {},
      });
    }
    if (request.method === "PUT")
      objects.set(path, { bytes: new Uint8Array(await request.arrayBuffer()), headers: request.headers });
    if (request.method === "DELETE") objects.delete(path);
    return new Response(null, { status: request.method === "DELETE" ? 204 : 200 });
  });

  const pathOf = (key: string) => `/${env.STORAGE_PREFIX}/${key}`;
  // The next request to the bucket answers this, as storage does when it refuses one.
  const failNext = (status: number, code = "InternalError", message = "We encountered an internal error.") =>
    refusals.push({ status, code, message });
  return { objects, uploads, requests, pathOf, failNext, object: (key: string) => objects.get(pathOf(key)) };
}
