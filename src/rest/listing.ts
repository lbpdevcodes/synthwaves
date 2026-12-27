import type { Context } from "hono";
import type { SignedIn } from "./authentication";
import { orderBy } from "./ordering";
import { Page } from "./pagination";
import type { Params } from "./request-params";

export interface Statement {
  table: string;
  where: string[]; // the conditions, in Rails' order, with literal values
  order: string; // the ORDER BY clause
  joins?: string;
  distinct?: boolean;
}

export interface Listing extends Omit<Statement, "order"> {
  columns: readonly string[]; // the table's columns, which Orderable accepts as sort
}

// A paged relation's statements as Rails runs them: Pagy's count(:all), then the ordered page. A
// DISTINCT relation counts over its own SELECT, as Active Record writes it.
export async function pageOf<Row>(db: D1Database, page: Page, statement: Statement) {
  const { table, joins = "", where, distinct = false } = statement;
  const body = `FROM "${table}" ${joins}WHERE ${where.join(" AND ")}`;
  const select = `SELECT ${distinct ? "DISTINCT " : ""}"${table}".* ${body}`;
  const count = distinct
    ? `SELECT COUNT(*) AS n FROM (${select}) AS subquery_for_count`
    : `SELECT COUNT(*) AS n ${body}`;

  const total = (await db.prepare(count).first<number>("n")) ?? 0;
  const { results } = await db.prepare(`${select} ${statement.order} ${page.sql}`).all<Row>();
  return { rows: results, pagination: page.meta(total) };
}

// The first rows of a listing in Orderable's order, with no count: the MCP list tools' limit.
export async function firstRows<Row>(db: D1Database, params: Params, listing: Listing, limit: number) {
  const { table, joins = "", where, distinct = false } = listing;
  const { results } = await db
    .prepare(
      `SELECT ${distinct ? "DISTINCT " : ""}"${table}".* FROM "${table}" ${joins}WHERE ${where.join(" AND ")} ${orderBy(params, table, listing.columns)} LIMIT ${limit}`,
    )
    .all<Row>();
  return results;
}

// An index action: Orderable's sort and Pagy's paging, from the request's params.
export const listPage = <Row>(c: Context<SignedIn>, params: Params, listing: Listing) =>
  pageOf<Row>(c.env.DB, new Page(params), { ...listing, order: orderBy(params, listing.table, listing.columns) });
