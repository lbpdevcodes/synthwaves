import { request as requestHttp, type IncomingHttpHeaders } from "node:http";
import { request as requestHttps } from "node:https";
import type { Readable } from "node:stream";
import { URL } from "node:url";
import { ScriptError } from "./errors.ts";

export interface Delivery {
  method: string;
  headers?: Record<string, string>;
  body?: string | Buffer | Readable;
  // How long the other side may go without taking or sending a byte.
  quietMs?: number;
}

export interface Answer {
  status: number;
  ok: boolean;
  headers: IncomingHttpHeaders;
  text: string;
}

const QUIET_MS = 60_000;

// One HTTP exchange at a time, stopped by the signal (Ctrl-C). node:http, not fetch, whose wait for an
// answer is fixed at five minutes: storage can take longer to confirm a large file. Nothing is sent
// twice, since a body read from disk is half gone by the time a connection drops.
export class Connection {
  readonly #signal: AbortSignal | undefined;

  constructor(signal?: AbortSignal) {
    this.#signal = signal;
  }

  // For what must still be sent after Ctrl-C.
  uninterrupted(): Connection {
    return new Connection();
  }

  async deliver(url: URL, { method, headers, body, quietMs = QUIET_MS }: Delivery): Promise<Answer> {
    this.#signal?.throwIfAborted();
    try {
      return await exchange(url, { method, headers, body, quietMs, signal: this.#signal });
    } catch (error) {
      this.#signal?.throwIfAborted();
      throw new ScriptError(`connection to ${url.hostname} failed: ${reasonOf(error)}`, { cause: error });
    }
  }
}

type Exchange = Delivery & { quietMs: number; signal: AbortSignal | undefined };

function exchange(url: URL, { method, headers, body, quietMs, signal }: Exchange): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const send = url.protocol === "https:" ? requestHttps : requestHttp;
    const request = send(url, { method, headers, signal, agent: false }, (response) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk: Buffer) => chunks.push(chunk));
      response.on("error", reject);
      response.on("end", () => {
        const status = response.statusCode!;
        const text = Buffer.concat(chunks).toString();
        resolve({ status, ok: status >= 200 && status < 300, headers: response.headers, text });
      });
    });
    request.setTimeout(quietMs, () => request.destroy(new Error(`no answer for ${quietMs / 1000} seconds`)));
    request.on("error", reject);
    if (body === undefined || typeof body === "string" || Buffer.isBuffer(body)) return void request.end(body);
    body.on("error", (error) => request.destroy(error));
    request.on("close", () => body.destroy());
    body.pipe(request);
  });
}

// A host with several addresses fails with one error for each, under an empty message.
function reasonOf(error: unknown): string {
  if (error instanceof AggregateError) return reasonOf(error.errors[0]);
  return error instanceof Error ? error.message : String(error);
}
