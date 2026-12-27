import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { basename } from "node:path";
import { onTestFinished } from "vitest";

export interface Received {
  call: string;
  query: Record<string, string>;
  headers: IncomingHttpHeaders;
  body: Buffer;
}

export interface Reply {
  status?: number;
  json?: unknown;
  text?: string;
  bytes?: Buffer;
  headers?: Record<string, string>;
}

// "drop" closes the connection as soon as the request's headers are in; "stall" never answers.
export type Answer = Reply | "drop" | "stall";
type Route = Answer | ((request: Received) => Answer);

// Plays synthwaves.fm and its storage on a loopback port. It answers each request by method and path,
// files a video sent with its details ready, and refuses a subtitle file whose name mentions "notes".
export class FakeSynthwaves {
  readonly requests: Received[] = [];
  readonly #server: Server;
  readonly #routes = new Map<string, Route[]>();

  constructor() {
    this.#server = createServer((request, response) => {
      const { pathname, searchParams } = new URL(request.url!, "http://fake");
      const call = `${request.method} ${pathname}`;
      const received = {
        call,
        query: Object.fromEntries(searchParams),
        headers: request.headers,
        body: Buffer.alloc(0),
      };
      this.requests.push(received);
      const routes = this.#routes.get(call);
      const route = routes && routes.length > 1 ? routes.shift()! : routes?.[0];
      if (route === "drop") return void request.socket.destroy();
      const chunks: Buffer[] = [];
      request.on("data", (chunk: Buffer) => chunks.push(chunk));
      request.on("end", () => {
        received.body = Buffer.concat(chunks);
        const answer = typeof route === "function" ? route(received) : (route ?? this.#usual(received));
        if (answer === "drop") return void request.socket.destroy();
        if (answer === "stall") return;
        response.writeHead(answer.status ?? 200, answer.headers);
        response.end(answer.bytes ?? answer.text ?? (answer.json === undefined ? "" : JSON.stringify(answer.json)));
      });
    });
  }

  static async start(): Promise<FakeSynthwaves> {
    const fake = new FakeSynthwaves();
    await new Promise<void>((resolve) => fake.#server.listen(0, "127.0.0.1", resolve));
    onTestFinished(() => fake.stop());
    return fake;
  }

  get url() {
    return `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}`;
  }

  // Answers for a call, in turn; the last one stays.
  on(call: string, ...routes: Route[]) {
    this.#routes.set(call, routes);
    return this;
  }

  to(call: string): Received[] {
    return this.requests.filter((request) => request.call === call);
  }

  json(call: string): Record<string, unknown>[] {
    return this.to(call).map((request) => JSON.parse(request.body.toString()) as Record<string, unknown>);
  }

  stop() {
    this.#server.closeAllConnections();
    return new Promise<void>((resolve) => this.#server.close(() => resolve()));
  }

  #usual({ call, body, query }: Received): Reply {
    const sent = () => JSON.parse(body.toString()) as Record<string, unknown>;
    switch (call) {
      case "POST /api/v1/auth/token":
        return { json: { token: "token" } };
      case "POST /api/import/direct_uploads":
        return { status: 201, json: { signed_id: "blob", direct_upload: { url: `${this.url}/storage`, headers: {} } } };
      case "PUT /storage":
        return { headers: { etag: '"etag"' } };
      case "POST /api/import/multipart_upload":
        return { status: 201, json: { signed_id: "joined", upload_id: "upload-1", part_size: 10 } };
      case "POST /api/import/multipart_upload/parts":
        return {
          status: 201,
          json: {
            url: `${this.url}/part?partNumber=${sent().part_number}`,
            headers: { "Content-MD5": sent().checksum },
          },
        };
      case "PUT /part":
        return { headers: { etag: `"etag-${query.partNumber}"` } };
      case "POST /api/import/multipart_upload/completion":
        return { json: { signed_id: "joined" } };
      case "DELETE /api/import/multipart_upload":
        return { status: 204 };
      case "POST /api/import/videos":
        return { status: 201, json: { id: 7, title: "Heat", status: sent().details ? "ready" : "processing" } };
      case "POST /api/import/videos/7/subtitles":
        return subtitleReply(sent().filename as string);
      default:
        return { status: 404, json: { error: `no route for ${call}` } };
    }
  }
}

function subtitleReply(filename: string): Reply {
  if (filename.includes("notes")) return { status: 422, json: { error: `${filename}: no subtitle cues found` } };
  return { status: 201, json: { id: 1, label: basename(filename).replace(/\.\w+$/, "") } };
}
