// Turns rows read from the Rails SQLite snapshot into SQL that D1 accepts.
// D1 refuses a statement over 100 KB, so rows are batched under a byte limit, and a
// value too long for any one statement is inserted empty and appended in chunks.

export type SqlValue = string | number | bigint | null | Uint8Array;
export type Row = SqlValue[];

const DEFAULT_MAX_BYTES = 90_000;

const byteLength = (text: string) => new TextEncoder().encode(text).length;
const quoteName = (name: string) => `"${name}"`;
const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

export function sqlLiteral(value: SqlValue): string {
  if (value === null) return "NULL";
  if (typeof value === "string") return `'${value.replaceAll("'", "''")}'`;
  if (value instanceof Uint8Array) return `X'${hex(value)}'`;
  return String(value);
}

const tuple = (row: Row) => `(${row.map(sqlLiteral).join(", ")})`;

export function insertStatements(
  table: string,
  columns: string[],
  rows: Row[],
  { maxBytes = DEFAULT_MAX_BYTES } = {},
): string[] {
  const header = `INSERT INTO ${quoteName(table)} (${columns.map(quoteName).join(", ")}) VALUES `;
  const headerBytes = byteLength(header);
  const statements: string[] = [];
  let batch: string[] = [];
  // The batch's bytes as it would be written: its tuples and the ", " between them. Counted as rows
  // join, so a table costs one pass, not a re-encoding of the batch for every row.
  let batchBytes = 0;

  const flush = () => {
    if (batch.length) statements.push(`${header}${batch.join(", ")};`);
    batch = [];
    batchBytes = 0;
  };

  for (const row of rows) {
    const values = tuple(row);
    const valueBytes = byteLength(values);
    if (headerBytes + valueBytes + 1 > maxBytes) {
      flush();
      statements.push(...oversizedRow(table, columns, row, header, maxBytes));
      continue;
    }
    if (batch.length && headerBytes + batchBytes + 2 + valueBytes + 1 > maxBytes) flush();
    batchBytes += (batch.length ? 2 : 0) + valueBytes;
    batch.push(values);
  }
  flush();
  return statements;
}

// Inserts the row with its strings empty, then appends each string in chunks.
function oversizedRow(table: string, columns: string[], row: Row, header: string, maxBytes: number): string[] {
  const idIndex = columns.indexOf("id");
  if (idIndex < 0) throw new Error(`${table}: a row over ${maxBytes} bytes needs an id column to append to`);

  const insert = `${header}${tuple(row.map((value) => (typeof value === "string" ? "" : value)))};`;
  if (byteLength(insert) > maxBytes) throw new Error(`${table} row ${row[idIndex]}: too large even without its text`);

  const appends = columns.flatMap((column, i) => {
    const value = row[i];
    return typeof value === "string" && value
      ? appendStatements(table, column, value, row[idIndex] ?? null, maxBytes)
      : [];
  });
  return [insert, ...appends];
}

function appendStatements(table: string, column: string, value: string, id: SqlValue, maxBytes: number): string[] {
  const statement = (chunk: string) =>
    `UPDATE ${quoteName(table)} SET ${quoteName(column)} = ${quoteName(column)} || ${sqlLiteral(chunk)} WHERE "id" = ${sqlLiteral(id)};`;
  const budget = maxBytes - byteLength(statement(""));
  return chunks(value, budget).map(statement);
}

// Splits on code points, so each chunk's quoted literal stays within the budget.
function chunks(value: string, budget: number): string[] {
  const result: string[] = [];
  let current = "";
  let size = 0;
  for (const character of value) {
    const cost = byteLength(character) * (character === "'" ? 2 : 1);
    if (size + cost > budget) {
      result.push(current);
      current = "";
      size = 0;
    }
    current += character;
    size += cost;
  }
  if (current) result.push(current);
  return result;
}

export interface Sequence {
  name: string;
  seq: number | bigint;
}

// Sets each AUTOINCREMENT counter to the snapshot's own. Inserting rows with their ids
// leaves the counter at the highest id, below Rails' wherever the newest rows were deleted.
export function sequenceStatements(sequences: Sequence[]): string[] {
  return sequences.map(
    ({ name, seq }) =>
      `DELETE FROM sqlite_sequence WHERE name = ${sqlLiteral(name)}; ` +
      `INSERT INTO sqlite_sequence (name, seq) VALUES (${sqlLiteral(name)}, ${sqlLiteral(seq)});`,
  );
}
