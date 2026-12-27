import { REBUILD_TRACKS_SEARCH } from "../lib/search-index";
import { insertStatements, sequenceStatements, type Row, type SqlValue } from "../lib/sql-dump";
import { BACKUP_TABLES, ROW_QUERIES } from "./tables";

const PAGE = 1000;

// Every row of the backup's tables as INSERTs (each under D1's statement limit), then each id counter,
// then the search index rebuilt. Read a page at a time, so a table never sits whole in memory.
export async function* dumpStatements(db: D1Database): AsyncGenerator<string> {
  for (const table of BACKUP_TABLES) yield* tableStatements(db, table);
  const { results } = await db
    .prepare(
      `SELECT "name", "seq" FROM "sqlite_sequence" WHERE "name" IN (${BACKUP_TABLES.map((name) => `'${name}'`).join(", ")}) ORDER BY "name"`,
    )
    .all<{ name: string; seq: number }>();
  yield* sequenceStatements(results);
  yield REBUILD_TRACKS_SEARCH;
}

async function* tableStatements(db: D1Database, table: string): AsyncGenerator<string> {
  if (ROW_QUERIES[table]) {
    const [columns, ...rows] = await db.prepare(ROW_QUERIES[table]).raw<unknown[]>({ columnNames: true });
    yield* insertStatements(table, columns as string[], rows.map(values));
    return;
  }
  let after = 0;
  for (;;) {
    const [columns, ...rows] = await db
      .prepare(`SELECT rowid AS "__rowid", * FROM "${table}" WHERE rowid > ? ORDER BY rowid LIMIT ${PAGE}`)
      .bind(after)
      .raw<unknown[]>({ columnNames: true });
    if (rows.length === 0) return;
    yield* insertStatements(
      table,
      (columns as string[]).slice(1),
      rows.map((row) => values(row.slice(1))),
    );
    after = rows.at(-1)![0] as number;
    if (rows.length < PAGE) return;
  }
}

// D1 answers a blob as an ArrayBuffer.
const values = (row: unknown[]): Row =>
  row.map((value) => (value instanceof ArrayBuffer ? new Uint8Array(value) : (value as SqlValue)));
