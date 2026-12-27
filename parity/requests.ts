// The requests the parity harness sends to Rails and to the Worker. A card that ports a
// surface adds its cases here; the surface counts as ported when its cases match.
export type Auth = "subsonic" | "jwt" | "mcp" | "none";

export interface ParityCase {
  name: string; // "<surface>/<what>", so --only subsonic/ picks a surface
  path: string;
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  params?: Record<string, string>; // the query string, or the form body when form is true
  form?: boolean;
  json?: unknown; // a JSON body
  raw?: { text: string; type: string }; // a body sent as it is: a form whose keys repeat, or JSON that doesn't parse
  files?: Record<string, { name: string; type: string; base64: string }>; // a multipart body: params, then these files
  auth?: Auth; // defaults to subsonic for /rest paths, jwt for /api/v1 and /api/import, none otherwise
  headers?: Record<string, string>; // sent as they are, over the auth's own
  masks?: [RegExp, string][]; // what is meant to differ, replaced on both sides before comparing
  expect?: "ok" | "error" | "either"; // what Rails must answer for the case to count; ok by default
  // count: random answers, where only the sizes of lists can agree. blob: media redirects, which must
  // name the same stored file (Rails' signed blob id against the Worker's presigned key). status:
  // Rails' HTML error pages, which wait for the UI phase, so only the status must agree.
  compare?: "exact" | "count" | "blob" | "status";
}

// A case that changes data, run by parity/writes.ts in order: the tables it names must match, row for
// row, in both databases after it.
export interface WriteCase extends ParityCase {
  tables: string[];
  // SQL run on both databases just before the case, for state no API can make (a TV sign-in someone
  // approved on the web).
  before?: string;
  // The playlist a random shuffle reorders: its entries are held to what a shuffle keeps (parity/
  // tables.ts, shuffleDifference) and left out of the playlist_tracks comparison.
  shuffles?: number;
  // A key of the previous case's JSON answer, from the same server, sent as this case's param (in its
  // JSON body when it has one): a signed blob id, which Rails and the Worker each sign with their own key.
  chain?: { from: string; param: string };
  // A file, in base64, PUT to the direct_upload URL each server answered, with the headers it named, as
  // a client sends one before it files it.
  upload?: string;
}

export const CASES: ParityCase[] = [
  { name: "subsonic/ping json", path: "/rest/ping", params: { f: "json" } },
  { name: "subsonic/ping xml", path: "/rest/ping.view" },
  { name: "subsonic/ping api prefix", path: "/api/rest/ping", params: { f: "json" } },
  { name: "subsonic/ping form post", path: "/rest/ping", method: "POST", form: true, params: { f: "json" } },
  {
    name: "subsonic/ping wrong password",
    path: "/rest/ping",
    auth: "none",
    params: { f: "json", u: "x", p: "y" },
    expect: "error",
  },
];

// Methods that take no parameters, each in JSON and in XML.
for (const method of ["getLicense", "getMusicFolders", "getIndexes", "getArtists"]) {
  CASES.push({ name: `subsonic/${method} json`, path: `/rest/${method}`, params: { f: "json" } });
  CASES.push({ name: `subsonic/${method} xml`, path: `/rest/${method}` });
}

// Proves JWT auth end to end: each server mints its own token, then answers with it.
CASES.push({ name: "rest/me with a token", path: "/api/v1/me" });
CASES.push({ name: "rest/me with no token", path: "/api/v1/me", auth: "none", expect: "error" });
CASES.push({
  name: "rest/me with a token neither signed",
  path: "/api/v1/me",
  auth: "none",
  headers: { authorization: "Bearer a.b.c" },
  expect: "error",
});
