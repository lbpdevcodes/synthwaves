// Loads a production snapshot of the Rails database into D1.
//
//   node scripts/import-production.ts --snapshot tmp/snapshots/production.sqlite3 \
//     --field-keys tmp/snapshots/youtube_api_keys.json [--remote --database <name>]
//
// The snapshot is one of Rails' nightly backups, and
// --field-keys is the output of scripts/decrypt-rails-fields.rb. FIELD_ENCRYPTION_KEY
// comes from the environment or .dev.vars. The target's rows are replaced, every table's
// count is checked against the snapshot, and any difference fails the run.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";
import { encryptField } from "../src/crypto/field-encryption.ts";
import { LIBRARY_TABLES, ROW_QUERIES } from "../src/backup/tables.ts";
import { REBUILD_TRACKS_SEARCH } from "../src/lib/search-index.ts";
import { insertStatements, sequenceStatements, type Row, type Sequence } from "../src/lib/sql-dump.ts";

// Parents before children, so every foreign key points at a row already loaded.
const TABLES = LIBRARY_TABLES;

const { values: options } = parseArgs({
  options: {
    snapshot: { type: "string" },
    "field-keys": { type: "string" },
    remote: { type: "boolean" },
    database: { type: "string" },
  },
});
if (!options.snapshot || !options["field-keys"]) throw new Error("--snapshot and --field-keys are required");

const snapshot = new DatabaseSync(options.snapshot, { readOnly: true });
const target = options.remote ? "--remote" : "--local";
// wrangler.jsonc names no database, so a remote one goes by the name it has in the account.
if (options.remote && !options.database) throw new Error("--remote needs --database, the D1 database's name");
const database = options.database ?? "DB";

function fieldEncryptionKey(): string {
  const fromEnv = process.env.FIELD_ENCRYPTION_KEY;
  if (fromEnv) return fromEnv;
  const devVars = existsSync(".dev.vars") ? readFileSync(".dev.vars", "utf8") : "";
  const match = devVars.match(/^FIELD_ENCRYPTION_KEY\s*=\s*"?([^"\n]+)"?/m);
  if (!match?.[1]) throw new Error("FIELD_ENCRYPTION_KEY is not set in the environment or .dev.vars");
  return match[1];
}

function rowsOf(table: string): { columns: string[]; rows: Row[] } {
  const statement = snapshot.prepare(ROW_QUERIES[table] ?? `SELECT * FROM "${table}" ORDER BY id`);
  const records = statement.all() as Record<string, Row[number]>[];
  const columns = statement.columns().map((column) => column.name);
  return { columns, rows: records.map((record) => columns.map((column) => record[column] ?? null)) };
}

// Swaps the Rails ciphertext of users.youtube_api_key for the Worker's own.
async function reencryptUsers(columns: string[], rows: Row[]): Promise<Row[]> {
  const plaintexts: Record<string, string> = JSON.parse(readFileSync(options["field-keys"]!, "utf8"));
  const [idAt, keyAt] = [columns.indexOf("id"), columns.indexOf("youtube_api_key")];
  const key = fieldEncryptionKey();
  return Promise.all(
    rows.map(async (row) => {
      if (row[keyAt] === null) return row;
      const plaintext = plaintexts[String(row[idAt])];
      if (!plaintext) throw new Error(`user ${row[idAt]}: no decrypted youtube_api_key in --field-keys`);
      return row.with(keyAt, await encryptField(plaintext, key));
    }),
  );
}

// The snapshot's AUTOINCREMENT counters for the tables we keep.
function snapshotSequences(): Sequence[] {
  const placeholders = TABLES.map(() => "?").join(", ");
  return snapshot
    .prepare(`SELECT name, seq FROM sqlite_sequence WHERE name IN (${placeholders}) ORDER BY name`)
    .all(...TABLES) as unknown as Sequence[];
}

async function importSql(): Promise<string> {
  const parts = [...TABLES].reverse().map((table) => `DELETE FROM "${table}";`);
  for (const table of TABLES) {
    const { columns, rows } = rowsOf(table);
    const loaded = table === "users" ? await reencryptUsers(columns, rows) : rows;
    parts.push(...insertStatements(table, columns, loaded));
  }
  parts.push(...sequenceStatements(snapshotSequences()));
  parts.push(REBUILD_TRACKS_SEARCH);
  return parts.join("\n");
}

function d1(args: string[]): string {
  return execFileSync("npx", ["wrangler", "d1", "execute", database, target, "--yes", ...args], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
}

function d1Query<T>(sql: string): T[] {
  const output = d1(["--json", "--command", sql]);
  return (JSON.parse(output) as { results: T[] }[])[0]?.results ?? [];
}

function reconcile(): string[] {
  // One row of scalar subqueries: D1 caps the terms of a compound SELECT well under 24.
  const countsSql = `SELECT ${TABLES.map((table) => `(SELECT count(*) FROM "${table}") AS "${table}"`).join(", ")}`;
  const loaded = new Map(Object.entries(d1Query<Record<string, number>>(countsSql)[0] ?? {}));
  const problems = TABLES.flatMap((table) => {
    const expected = Number((snapshot.prepare(`SELECT count(*) AS n FROM "${table}"`).get() as { n: number }).n);
    return loaded.get(table) === expected ? [] : [`${table}: snapshot ${expected}, D1 ${loaded.get(table)}`];
  });
  const [{ n: indexed } = { n: -1 }] = d1Query<{ n: number }>("SELECT count(*) AS n FROM tracks_search");
  if (indexed !== loaded.get("tracks"))
    problems.push(`tracks_search: ${indexed} rows for ${loaded.get("tracks")} tracks`);
  const violations = d1Query<object>("PRAGMA foreign_key_check");
  if (violations.length) problems.push(`foreign_key_check: ${violations.length} violations`);
  const counters = new Map(
    d1Query<Sequence>("SELECT name, seq FROM sqlite_sequence").map(({ name, seq }) => [name, Number(seq)]),
  );
  for (const { name, seq } of snapshotSequences()) {
    if (counters.get(name) !== Number(seq))
      problems.push(`${name} id counter: snapshot ${seq}, D1 ${counters.get(name)}`);
  }
  return problems;
}

mkdirSync("tmp/import", { recursive: true });
const sqlPath = "tmp/import/production.sql";
writeFileSync(sqlPath, await importSql());
console.log(`wrote ${sqlPath}; loading into D1 (${target})…`);
d1(["--file", sqlPath]);

const problems = reconcile();
if (problems.length) {
  console.error(`import FAILED:\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
console.log(`import ok: ${TABLES.length} tables match the snapshot, tracks_search rebuilt, no foreign key violations`);
