import { toI } from "../lib/ruby";
import type { Params } from "./request-params";

// Pagy 43's offset paging, as BaseController#per_page and #pagination_meta use it: page is to_i of the
// param, at least 1, and a page past the end is empty. per_page is 24 unless given (playlist tracks:
// 50), at most 100; below 1 Pagy raises, so the request is a 500 as in Rails.
export class Page {
  readonly number: number;
  readonly limit: number;

  constructor(params: Params, defaultLimit = 24) {
    this.number = Math.max(toI(params.get("page") ?? "1"), 1);
    this.limit = Math.min(toI(params.get("per_page") ?? String(defaultLimit)), 100);
    if (this.limit < 1) throw new Error(`Pagy refuses a limit of ${this.limit}`);
  }

  get sql(): string {
    return `LIMIT ${this.limit} OFFSET ${(this.number - 1) * this.limit}`;
  }

  meta(count: number) {
    return {
      page: this.number,
      per_page: this.limit,
      total_pages: Math.max(Math.ceil(count / this.limit), 1),
      total_count: count,
    };
  }
}
