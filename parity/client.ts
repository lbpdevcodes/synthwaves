// Sends one parity case to one server, with the credentials its auth needs.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Auth, ParityCase } from "./requests.ts";

export interface Credentials {
  email: string;
  subsonicPassword: string;
  clientId: string;
  secretKey: string;
}

export interface Answer {
  status: number;
  type: string;
  location: string;
  body: string;
  unmasked: string; // the body before the case's masks, for a case that chains from it
}

const SALT = "parity";

export class Client {
  private readonly tokens = new Map<string, Promise<string>>();
  private readonly credentials: Credentials;

  constructor(credentials: Credentials) {
    this.credentials = credentials;
  }

  static fromSetup(path = "tmp/parity/credentials.json"): Client {
    return new Client(JSON.parse(readFileSync(path, "utf8")));
  }

  async send(base: string, c: ParityCase): Promise<Answer> {
    const { url, init } = await this.request(base, c);
    const response = await fetch(url, { ...init, redirect: "manual" });
    const mask = (text: string) => (c.masks ?? []).reduce((result, [from, to]) => result.replace(from, to), text);
    const body = await response.text();
    return {
      status: response.status,
      type: response.headers.get("content-type") ?? "",
      location: mask(response.headers.get("location") ?? ""),
      body: mask(body),
      unmasked: body,
    };
  }

  private async request(base: string, c: ParityCase): Promise<{ url: URL; init: RequestInit }> {
    const auth = authOf(c);
    const params = { ...(auth === "subsonic" ? this.subsonicParams() : {}), ...c.params };
    const headers: Record<string, string> = { ...(await this.authHeaders(base, auth)), ...c.headers };
    const url = new URL(c.path, base);
    let body: string | FormData | undefined;
    if (c.files) {
      const form = new FormData();
      for (const [key, value] of Object.entries(params)) form.append(key, value);
      for (const [key, file] of Object.entries(c.files))
        form.append(
          key,
          new File([Uint8Array.from(atob(file.base64), (ch) => ch.charCodeAt(0))], file.name, { type: file.type }),
        );
      body = form;
    } else if (c.form) {
      headers["content-type"] = "application/x-www-form-urlencoded";
      body = new URLSearchParams(params).toString();
    } else {
      for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    }
    if (c.json !== undefined) {
      headers["content-type"] = "application/json";
      body = JSON.stringify(c.json);
    }
    if (c.raw) {
      headers["content-type"] = c.raw.type;
      body = c.raw.text;
    }
    return { url, init: { method: c.method ?? (body ? "POST" : "GET"), headers, body } };
  }

  private async authHeaders(base: string, auth: Auth): Promise<Record<string, string>> {
    if (auth === "jwt") return { authorization: `Bearer ${await this.token(base)}` };
    if (auth === "mcp")
      return { authorization: `Basic ${btoa(`${this.credentials.clientId}:${this.credentials.secretKey}`)}` };
    return {};
  }

  private subsonicParams() {
    const t = createHash("md5")
      .update(this.credentials.subsonicPassword + SALT)
      .digest("hex");
    return { u: this.credentials.email, t, s: SALT };
  }

  // One token per server per run. A server that won't issue one fails each JWT case with the reason.
  private token(base: string): Promise<string> {
    if (!this.tokens.has(base)) this.tokens.set(base, this.fetchToken(base));
    return this.tokens.get(base)!;
  }

  private async fetchToken(base: string): Promise<string> {
    const { clientId: client_id, secretKey: secret_key } = this.credentials;
    const response = await fetch(`${base}/api/v1/auth/token`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ client_id, secret_key }),
    });
    const text = await response.text();
    const token = response.ok ? (JSON.parse(text) as { token?: string }).token : undefined;
    if (!token) throw new Error(`${base} issued no token: ${response.status} ${text.slice(0, 120)}`);
    return token;
  }
}

export const isSubsonic = (c: ParityCase): boolean => c.path.startsWith("/rest") || c.path.startsWith("/api/rest");

export function authOf(c: ParityCase): Auth {
  if (c.auth) return c.auth;
  if (isSubsonic(c)) return "subsonic";
  return c.path.startsWith("/api/v1") || c.path.startsWith("/api/import") ? "jwt" : "none";
}
