import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";

export type Params = ReadonlyMap<string, string>;

// request.request_parameters: a JSON or form body. A JSON body that doesn't parse is a 400, as
// ActionDispatch's ParamsParser answers. Values other than strings, numbers and booleans are left out.
export async function bodyParams(c: Context): Promise<Params> {
  const type = c.req.header("content-type") ?? "";
  if (/json/i.test(type)) return fromObject(await parsedJson(await c.req.text()));
  if (/x-www-form-urlencoded|multipart\/form-data/i.test(type)) return fromObject(await c.req.parseBody());
  return new Map();
}

// params: the body, with the query string's values over it, as Rails merges them.
export async function allParams(c: Context): Promise<Params> {
  return new Map([...(await bodyParams(c)), ...new URL(c.req.url).searchParams]);
}

async function parsedJson(text: string): Promise<unknown> {
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new HTTPException(400, { message: "Bad Request" });
  }
}

function fromObject(value: unknown): Params {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return new Map();
  return new Map(
    Object.entries(value).flatMap(([key, item]) =>
      ["string", "number", "boolean"].includes(typeof item) ? [[key, String(item)] as const] : [],
    ),
  );
}
