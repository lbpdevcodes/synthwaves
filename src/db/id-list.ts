import { sql, type SQL } from "drizzle-orm";

// D1 binds at most 100 parameters per statement, and a list of ids can be longer. Ids are
// integers we read from the database, so they go into the SQL as literals, as Rails writes them.
export function idLiterals(ids: number[]): string {
  for (const id of ids) if (!Number.isSafeInteger(id)) throw new TypeError(`not an id: ${id}`);
  return ids.join(", ");
}

export const inIds = (column: SQL | { name: string }, ids: number[]): SQL =>
  sql`${column} IN (${sql.raw(idLiterals(ids))})`;
