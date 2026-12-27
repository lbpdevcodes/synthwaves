import type { HonoRequest } from "hono";
import { toI } from "../lib/ruby";
import { paramsFromQuery } from "../rest/rails-params";

// Subsonic clients send parameters in the query string or a form body, as Rails reads them.
export class SubsonicParams {
  private readonly pairs: [string, string][];

  constructor(pairs: [string, string][]) {
    this.pairs = pairs;
  }

  // Rails parses both into params before anything reads them, so a key sent plain and with brackets,
  // or a value that isn't URL-encoded UTF-8, is a 400 however the request ends.
  static async from(request: HonoRequest): Promise<SubsonicParams> {
    const url = new URL(request.url);
    paramsFromQuery(url.search.slice(1));
    const pairs = [...url.searchParams.entries()];
    if (request.header("content-type")?.startsWith("application/x-www-form-urlencoded")) {
      const body = await request.text();
      paramsFromQuery(body);
      pairs.push(...new URLSearchParams(body).entries());
    }
    return new SubsonicParams(pairs);
  }

  // The last value wins for a repeated key, as in Rails.
  get(key: string): string | undefined {
    return this.pairs.findLast(([k]) => k === key)?.[1];
  }

  present(key: string): string | undefined {
    const value = this.get(key);
    return value?.trim() ? value : undefined;
  }

  // params[:key] when it is present, as a list: every key[] value when the key comes with brackets
  // (Rails' array), else the last plain value. Absent, or a blank plain value, is undefined.
  list(key: string): string[] | undefined {
    const bracketed = this.pairs.filter(([k]) => k === `${key}[]`).map(([, value]) => value);
    if (bracketed.length) return bracketed;
    const value = this.present(key);
    return value === undefined ? undefined : [value];
  }

  // The base controller's param_values: every value of key, then every value of key[], from the query
  // string and the form body alike. Rails' params would keep only the last.
  all(key: string): string[] {
    return [
      ...this.pairs.filter(([k]) => k === key).map(([, value]) => value),
      ...this.pairs.filter(([k]) => k === `${key}[]`).map(([, value]) => value),
    ];
  }

  has(key: string): boolean {
    return this.pairs.some(([k]) => k === key);
  }

  // A record id as Active Record casts params[:id]: Ruby's to_i, so "995abc" finds 995.
  id(): number {
    return toI(this.get("id"));
  }
}
