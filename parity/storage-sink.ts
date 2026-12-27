// Stands in for the bucket while the Worker runs for parity: keeps what each PUT sends, in memory, by
// path, and answers a GET (a Range of it) as the bucket would, so attaching a direct upload can read it.
// start.sh points STORAGE_UPLOAD_ENDPOINT here. It is YouTube too, for both apps: the Data API and
// thumbnails, from parity/youtube-fixtures.ts.
import { createServer } from "node:http";
import { youtube } from "./youtube-fixtures.ts";

const port = Number(process.argv[2] ?? 9137);
const objects = new Map<string, Buffer>();
const NO_SUCH_KEY = "<Error><Code>NoSuchKey</Code><Message>The specified key does not exist.</Message></Error>";

createServer((request, response) => {
  const chunks: Buffer[] = [];
  request.on("data", (chunk: Buffer) => chunks.push(chunk));
  request.on("end", async () => {
    const url = new URL(`http://127.0.0.1:${port}${request.url}`);
    const faked = await youtube.handle(new Request(url));
    if (faked) {
      response.writeHead(faked.status, Object.fromEntries(faked.headers));
      response.end(Buffer.from(await faked.arrayBuffer()));
      return;
    }
    const path = decodeURIComponent(url.pathname);
    if (request.method === "PUT" && !url.searchParams.has("uploadId")) objects.set(path, Buffer.concat(chunks));
    if (request.method === "DELETE") objects.delete(path);
    if (request.method !== "GET") {
      response.statusCode = request.method === "DELETE" ? 204 : 200;
      response.end();
      return;
    }
    const object = objects.get(path);
    if (!object) {
      response.writeHead(404, { "content-type": "application/xml" });
      response.end(NO_SUCH_KEY);
      return;
    }
    const range = /^bytes=(\d+)-(\d+)$/.exec(request.headers.range ?? "");
    response.statusCode = range ? 206 : 200;
    response.end(range ? object.subarray(Number(range[1]), Number(range[2]) + 1) : object);
  });
}).listen(port, "127.0.0.1");
