import { URL } from "node:url";
import type { Answer, Connection } from "./connection.ts";
import { Refusal } from "./errors.ts";

export interface Account {
  host: string;
  clientId: string;
  secretKey: string;
}

export interface Request {
  // What to say when the server refuses: "direct upload rejected".
  failure: string;
  body?: unknown;
  // A body that isn't JSON, with its type.
  raw?: { type: string; bytes: Buffer };
}

const TOKEN_LIFE_MS = 50 * 60 * 1000;

// synthwaves.fm as the scripts reach it: a token from the API key (kept for 50 minutes of its hour, so
// one is never too old after a long upload), then JSON in and out. A refusal names what failed, the
// status and the server's own reason.
export class SynthwavesApi {
  readonly connection: Connection;
  readonly #account: Account;
  #token: { value: string; until: number } | null = null;

  constructor(connection: Connection, account: Account) {
    this.connection = connection;
    this.#account = account;
  }

  get<T>(path: string, request: Request): Promise<T> {
    return this.#authorized<T>("GET", path, request);
  }

  post<T>(path: string, request: Request): Promise<T> {
    return this.#authorized<T>("POST", path, request);
  }

  // Deletes even after Ctrl-C, which is when an unfinished upload has to go. The answer has no body.
  async delete(path: string, { failure }: Request): Promise<void> {
    const connection = this.connection.uninterrupted();
    const headers = { authorization: `Bearer ${await this.#signedIn(connection)}` };
    const answer = await connection.deliver(this.#url(path), { method: "DELETE", headers });
    if (!answer.ok) throw new Refusal(`${failure} (${answer.status})`, answer.status);
  }

  async #authorized<T>(method: string, path: string, request: Request): Promise<T> {
    const authorization = `Bearer ${await this.#signedIn(this.connection)}`;
    return this.#send<T>(this.connection, method, path, request, { authorization });
  }

  async #signedIn(connection: Connection): Promise<string> {
    if (this.#token && Date.now() < this.#token.until) return this.#token.value;
    const body = { client_id: this.#account.clientId, secret_key: this.#account.secretKey };
    const request = { failure: "authentication failed", body };
    const { token } = await this.#send<{ token: string }>(connection, "POST", "api/v1/auth/token", request, {});
    this.#token = { value: token, until: Date.now() + TOKEN_LIFE_MS };
    return token;
  }

  async #send<T>(
    connection: Connection,
    method: string,
    path: string,
    { failure, body, raw }: Request,
    headers: Record<string, string>,
  ): Promise<T> {
    const bytes = raw?.bytes ?? Buffer.from(body === undefined ? "" : JSON.stringify(body));
    const answer = await connection.deliver(this.#url(path), {
      method,
      headers: { ...headers, "content-type": raw?.type ?? "application/json", "content-length": String(bytes.length) },
      body: bytes,
    });
    return parsed<T>(answer, failure);
  }

  #url(path: string): URL {
    return new URL(path, `${this.#account.host}/`);
  }
}

function parsed<T>(answer: Answer, failure: string): T {
  const json = parse(answer.text);
  if (answer.ok && json !== undefined) return json as T;
  throw new Refusal(`${failure} (${answer.status}): ${reasonIn(json)}`, answer.status);
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function reasonIn(json: unknown): string {
  if (typeof json !== "object" || json === null) return "the server replied with something other than JSON";
  const { error, errors } = json as { error?: string; errors?: string[] };
  return error ?? [errors ?? []].flat().join(", ");
}
