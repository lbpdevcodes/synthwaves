import { toXmlDocument, type XmlHash } from "./xml";

export const API_VERSION = "1.16.1";
const SERVER_NAME = "synthwaves.fm";

export const ok = (data: XmlHash = {}): XmlHash => ({
  status: "ok",
  version: API_VERSION,
  type: SERVER_NAME,
  serverVersion: "0.1.0",
  openSubsonic: true,
  ...data,
});

// A method throws this to answer with Subsonic's error envelope, as Rails' render_subsonic_error does.
export class SubsonicError extends Error {
  readonly code: number;

  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

export const failure = (code: number, message: string): XmlHash => ({
  status: "failed",
  version: API_VERSION,
  type: SERVER_NAME,
  error: { code, message },
});

// Subsonic answers errors with HTTP 200 too; the envelope's status carries the outcome.
export const render = (body: XmlHash, format: string | undefined): Response =>
  format === "json"
    ? respond(JSON.stringify({ "subsonic-response": body }), "application/json")
    : respond(toXmlDocument("subsonic-response", body), "application/xml");

const respond = (text: string, type: string) =>
  new Response(text, { headers: { "content-type": `${type}; charset=utf-8` } });
