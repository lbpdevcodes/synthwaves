import { idLiterals } from "../db/id-list";

// association.size for many owners at once: how many rows of a table point at each id.
export async function countsBy(db: D1Database, table: string, column: string, ids: number[]) {
  const rows = await db
    .prepare(
      `SELECT "${column}" AS owner, COUNT(*) AS n FROM "${table}" WHERE "${column}" IN (${idLiterals(ids)}) GROUP BY "${column}"`,
    )
    .all<{ owner: number; n: number }>();
  const counts = new Map(rows.results.map((row) => [row.owner, row.n]));
  return (id: number) => counts.get(id) ?? 0;
}
