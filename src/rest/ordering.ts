import type { Params } from "./request-params";

// Orderable: the sort param when it names a column of the table (ApplicationRecord.sortable_columns),
// else created_at; the direction when it is asc or desc, else desc.
export function orderBy(params: Params, table: string, columns: readonly string[]): string {
  const sort = params.get("sort") ?? "";
  const direction = params.get("direction") ?? "";
  const column = columns.includes(sort) ? sort : "created_at";
  return `ORDER BY "${table}"."${column}" ${["asc", "desc"].includes(direction) ? direction.toUpperCase() : "DESC"}`;
}
