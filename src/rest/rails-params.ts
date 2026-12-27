import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { blank, integerForWhere, numberText } from "../lib/ruby";

// ActionController's params as Rails 8.1 builds them for a write: nested keys, lists, and the JSON
// body's own types. Hashes have no prototype, so a key named __proto__ is only a key.
export type ParamValue = string | number | boolean | null | File | ParamValue[] | ParamHash;
export interface ParamHash {
  [key: string]: ParamValue;
}
export type Scalar = string | number | boolean | null | File;

// Where Rails raises an error its controller doesn't rescue, so the answer is its error page. The
// status is the one ActionDispatch's rescue_responses gives the error: 422 for RecordInvalid, 500 for
// anything unlisted, such as a NoMethodError on a param of the wrong shape.
export class RailsCrash extends Error {
  readonly status: 404 | 422 | 500;

  constructor(message?: string, status: 404 | 422 | 500 = 500) {
    super(message);
    this.status = status;
  }
}

// What Rails' error pages say for an exception that reaches them (rescue_responses), as plain text.
const CRASH_TEXT = { 404: "Not Found", 422: "Unprocessable Content", 500: "Internal Server Error" };

export const crashResponse = (crash: RailsCrash) =>
  new Response(CRASH_TEXT[crash.status], {
    status: crash.status,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });

// How Rails answers what it raised outside a controller's rescue: params it couldn't parse are its
// 400, and a crash its own status.
export function railsErrorResponse(error: Error): Response {
  if (error instanceof HTTPException && error.status === 400)
    return new Response("Bad Request", { status: 400, headers: { "content-type": "text/plain; charset=utf-8" } });
  if (error instanceof RailsCrash) return crashResponse(error);
  throw error;
}

// ParamsWrapper: a JSON body's model attributes, also under the model's key.
export interface Wrapping {
  key: string;
  attributes: readonly string[];
}

const DEPTH_LIMIT = 100;
const JSON_TYPES = new Set(["application/json", "text/x-json", "application/jsonrequest"]);
const FORM_TYPES = new Set(["application/x-www-form-urlencoded", "multipart/form-data"]);

const badRequest = () => new HTTPException(400, { message: "Bad Request" });
const hash = (): ParamHash => Object.create(null) as ParamHash;
export const isHash = (value: ParamValue | undefined): value is ParamHash =>
  typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof File);

// params: the body, then the query string's values over it, then the path's. A wrapping copies a JSON
// body's attributes under its key, unless params already has that key.
export async function railsParams(c: Context, wrapping?: Wrapping): Promise<ParamHash> {
  const { body, isJson } = await requestParameters(c);
  const params: ParamHash = Object.assign(
    hash(),
    body,
    paramsFromQuery(new URL(c.req.url).search.slice(1)),
    c.req.param(),
  );
  if (wrapping && isJson && !Object.hasOwn(params, wrapping.key)) {
    const wrapped = hash();
    for (const name of wrapping.attributes) if (Object.hasOwn(body, name)) wrapped[name] = body[name]!;
    params[wrapping.key] = wrapped;
  }
  return params;
}

// request_parameters: a JSON body by its own types, a form by its nested keys, else nothing. Rack
// reads a POST with no content type as a form.
export async function requestParameters(c: Context): Promise<{ body: ParamHash; isJson: boolean }> {
  const type = (c.req.header("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  if (JSON_TYPES.has(type)) return { body: paramsFromJsonText(await c.req.text()), isJson: true };
  if (type === "multipart/form-data")
    return { body: paramsFromPairs([...(await c.req.formData()).entries()]), isJson: false };
  if (FORM_TYPES.has(type) || (type === "" && c.req.method === "POST"))
    return { body: paramsFromQuery(await c.req.text()), isJson: false };
  return { body: hash(), isJson: false };
}

// An empty body is no params; anything else must parse, or it is a 400.
function paramsFromJsonText(text: string): ParamHash {
  if (text === "") return hash();
  try {
    return paramsFromJson(JSON.parse(text));
  } catch {
    throw badRequest();
  }
}

// A JSON body: an object as it is, anything else under _json, with nulls dropped from every list
// (Request::Utils.normalize_encode_params).
export function paramsFromJson(value: unknown): ParamHash {
  const munged = deepMunge(value);
  if (isHash(munged)) return munged;
  const params = hash();
  params._json = munged;
  return params;
}

function deepMunge(value: unknown): ParamValue {
  if (Array.isArray(value)) return value.map(deepMunge).filter((item) => item !== null);
  if (typeof value !== "object" || value === null) return value as ParamValue;
  const munged = hash();
  for (const [key, item] of Object.entries(value)) munged[key] = deepMunge(item);
  return munged;
}

// A query string or form body (ActionDispatch::QueryParser.each_pair): pairs split on "&" and the
// spaces after it, a pair with no "=" a nil, each side decoded.
export function paramsFromQuery(text: string): ParamHash {
  const pairs = text
    .split(/& */)
    .filter((part) => part !== "")
    .map((part): [string, string | null] => {
      const at = part.indexOf("=");
      return at < 0 ? [decode(part), null] : [decode(part.slice(0, at)), decode(part.slice(at + 1))];
    });
  return paramsFromPairs(pairs);
}

// URI.decode_www_form_component: "+" is a space, and a "%" not followed by two hex digits, or bytes
// that aren't UTF-8, are a 400.
function decode(text: string): string {
  if (/%(?![0-9a-f]{2})/i.test(text)) throw badRequest();
  const bytes: number[] = [];
  for (const piece of text.replaceAll("+", " ").split(/(%[0-9a-f]{2})/i))
    if (/^%[0-9a-f]{2}$/i.test(piece)) bytes.push(parseInt(piece.slice(1), 16));
    else bytes.push(...new TextEncoder().encode(piece));
  try {
    // ignoreBOM keeps a leading byte order mark, as Ruby does.
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(new Uint8Array(bytes));
  } catch {
    throw badRequest();
  }
}

// ActionDispatch::ParamBuilder.from_pairs.
function paramsFromPairs(pairs: [string, ParamValue][]): ParamHash {
  const params = hash();
  for (const [name, value] of pairs) store(params, name, value, 0);
  return params;
}

// ParamBuilder#store_nested_param, line for line: a[b] nests a hash, a[] a list, a[][b] a list of
// hashes, and a key that is already the other shape is a 400.
function store(params: ParamHash, name: string, v: ParamValue, depth: number): ParamValue | undefined {
  if (depth >= DEPTH_LIMIT) throw badRequest();
  const [k, after] = splitName(name, depth);
  if (k === "") return undefined;

  if (after === "") {
    if (k === "[]" && depth !== 0) return v === null ? [] : [v];
    params[k] = v;
  } else if (after === "[") {
    params[name] = v;
  } else if (after === "[]") {
    const list = (params[k] ??= []);
    if (!Array.isArray(list)) throw badRequest();
    if (v !== null) list.push(v);
  } else if (after.startsWith("[]")) {
    const inner = after.slice(3, after.length - 1);
    const simple = after[2] === "[" && after.endsWith("]") && inner !== "" && !/[[\]]/.test(inner);
    const childKey = simple ? inner : after.slice(2);
    const list = (params[k] ??= []);
    if (!Array.isArray(list)) throw badRequest();
    const last = list.at(-1);
    if (isHash(last) && !hasKey(last, childKey)) store(last, childKey, v, depth + 1);
    else list.push(store(hash(), childKey, v, depth + 1) ?? null);
  } else {
    const nested = (params[k] ??= hash());
    if (!isHash(nested)) throw badRequest();
    params[k] = store(nested, after, v, depth + 1) ?? null;
  }
  return params;
}

function splitName(name: string, depth: number): [string, string] {
  if (depth === 0) {
    const start = name.indexOf("[", 1);
    return start < 0 ? [name, ""] : [name.slice(0, start), name.slice(start)];
  }
  if (name.startsWith("[]")) return ["[]", name.slice(2)];
  const end = name.indexOf("]", 1);
  if (name.startsWith("[") && end > 0) return [name.slice(1, end), name.slice(end + 1)];
  return [name, ""];
}

// ParamBuilder#params_hash_has_key?
function hasKey(params: ParamHash, key: string): boolean {
  if (key.includes("[]")) return false;
  let at: ParamValue = params;
  for (const part of key.split(/[[\]]+/)) {
    if (part === "") continue;
    if (!isHash(at) || !Object.hasOwn(at, part)) return false;
    at = at[part]!;
  }
  return true;
}

// params.require(key) for a hash: a missing or blank key is a 400 (ParameterMissing). Rails returns
// any other present value, or false, and the permit after it raises on anything but a hash.
export function requireHash(params: ParamHash, key: string): ParamHash {
  const value = Object.hasOwn(params, key) ? params[key]! : null;
  if (value !== false && isBlank(value)) throw badRequest();
  if (!isHash(value)) throw new RailsCrash(`params[:${key}] is not a hash`);
  return value;
}

// Object#blank? for a param.
function isBlank(value: ParamValue): boolean {
  if (value === null || value === false) return true;
  if (typeof value === "string") return blank(value);
  if (Array.isArray(value)) return value.length === 0;
  if (isHash(value)) return Object.keys(value).length === 0;
  return false;
}

export const present = (value: ParamValue | undefined) => value !== undefined && !isBlank(value);

// permit(*keys): the keys given, when they hold a permitted scalar (no list or hash).
export function permitScalars(params: ParamHash, keys: readonly string[]): Record<string, Scalar> {
  const permitted: Record<string, Scalar> = Object.create(null) as Record<string, Scalar>;
  for (const key of keys) {
    const value = params[key];
    if (Object.hasOwn(params, key) && (value === null || !(Array.isArray(value) || isHash(value))))
      permitted[key] = value as Scalar;
  }
  return permitted;
}

// A param as find and where cast it for an integer column (ActiveModel::Type::Integer): a string by how
// it starts ("12abc" is 12, "abc" nothing), a number truncated, true 1 and false 0. Rails' find takes a
// list as several ids, which no client sends, so a list, hash or file is a 500 here.
export function idParam(value: ParamValue): number | null {
  if (typeof value === "string") return integerForWhere(value);
  if (typeof value === "number") return Math.trunc(value);
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value === null) return null;
  throw new RailsCrash("an id that is a list, a hash or a file");
}

// Object#to_s on a param: nil (or none) is "", true "true", a number its Ruby text. A list or hash
// prints as Ruby's inspect, which no client sends, so it is a 500 here.
export function paramToS(value: ParamValue | undefined): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number") return numberText(value);
  if (typeof value === "boolean") return String(value);
  throw new RailsCrash("to_s on a list, a hash or a file");
}

// A param that must be one value (string, number, boolean or nil): a list, hash or file is a 500 here.
export function scalarParam(value: ParamValue | undefined): Scalar {
  if (value === undefined) return null;
  if (Array.isArray(value) || isHash(value) || value instanceof File) throw new RailsCrash("not a single value");
  return value;
}
