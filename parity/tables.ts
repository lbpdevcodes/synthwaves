// Reads a table from both parity databases, for write cases: Rails' copy and the Worker's local D1.
// Any timestamp from the run on reads as "<now>", on both sides, in rows and in answers alike, so a
// row only one side touched still differs.
import { readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const D1_DIR = ".wrangler/state/v3/d1/miniflare-D1DatabaseObject";

export const RAILS_DB = "tmp/parity/rails.sqlite3";

export function workerDb(): string {
  const files = readdirSync(D1_DIR).filter((name) => name.endsWith(".sqlite") && name !== "metadata.sqlite");
  if (files.length !== 1) throw new Error(`expected one D1 database in ${D1_DIR}, found ${files.length}`);
  return `${D1_DIR}/${files[0]}`;
}

const STORED = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(\.\d+)?$/;
const RENDERED = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/;

export class Recency {
  private readonly since: number;

  constructor(since: number) {
    this.since = since;
  }

  // A JSON value or row with each timestamp at or after the run's start replaced by "<now>".
  mask(value: unknown): unknown {
    if (typeof value === "string") return this.recent(value) ? "<now>" : value;
    if (Array.isArray(value)) return value.map((item) => this.mask(item));
    if (value && typeof value === "object")
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, this.mask(item)]));
    return value;
  }

  private recent(text: string): boolean {
    if (STORED.test(text)) return Date.parse(`${text.replace(" ", "T")}Z`) >= this.since;
    return RENDERED.test(text) && Date.parse(text) >= this.since;
  }
}

// Each row as one line of JSON, its columns sorted by name, in the table's id order.
export function rows(path: string, table: string, recency: Recency, where = "1", orderBy?: string): string[] {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const order = orderBy ?? (table === "tracks_search" ? "CAST(track_id AS INTEGER), rowid" : "id");
    const statement = db.prepare(`SELECT * FROM "${table}" WHERE ${where} ORDER BY ${order}`);
    return (statement.all() as Record<string, unknown>[]).map((row) =>
      JSON.stringify(
        unkeyed(table, recency.mask(Object.fromEntries(Object.entries(row).sort(([a], [b]) => a.localeCompare(b))))),
      ),
    );
  } finally {
    db.close();
  }
}

// A blob made in the run has a random key on each side, a TV sign-in a random code and secret, and a
// Shuffle saved in the run a random seed, so they read as "<key>", "<code>", "<digest>" and "<seed>". A user's YouTube key is encrypted differently on
// each side (the import re-encrypts it), so it reads as "<encrypted>".
function unkeyed(table: string, row: unknown): unknown {
  const made = row as Record<string, unknown>;
  if (table === "users") return { ...made, youtube_api_key: made.youtube_api_key === null ? null : "<encrypted>" };
  if (table === "smart_playlist_shuffles" && made.updated_at === "<now>") return { ...made, seed: "<seed>" };
  if (made.created_at !== "<now>") return row;
  if (table === "active_storage_blobs") return { ...made, key: "<key>" };
  if (table === "device_sign_ins") return { ...made, code: "<code>", secret_digest: "<digest>" };
  return row;
}

// The first row where Rails' table and the Worker's differ, or null when they match. A where clause
// leaves rows out of the comparison.
export function tableDifference(table: string, recency: Recency, where = "1"): string | null {
  const rails = rows(RAILS_DB, table, recency, where);
  const worker = rows(workerDb(), table, recency, where);
  for (let i = 0; i < Math.max(rails.length, worker.length); i++)
    if (rails[i] !== worker[i])
      return `${table} row ${i + 1} of ${rails.length} | ${worker.length}:\n      rails  ${rails[i] ?? "(none)"}\n      worker ${worker[i] ?? "(none)"}`;
  return null;
}

// tracks_search's highest rowid on one side. The import rebuilds the index, so the snapshot's rows sit at
// different rowids on the two sides, and rows() sorts by track. The rows a case adds go in after this one.
export function highestRowid(path: string, table: string): number {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return (db.prepare(`SELECT coalesce(MAX(rowid), 0) AS top FROM "${table}"`).get() as { top: number }).top;
  } finally {
    db.close();
  }
}

// The rows each side added to the table since the given rowids, in the order they went in: the first
// that differs, or null. For tracks_search, Rails' after_commit order is the order the rows go in.
export function appendedDifference(table: string, since: { rails: number; worker: number }, recency: Recency) {
  const rails = rows(RAILS_DB, table, recency, `rowid > ${since.rails}`, "rowid");
  const worker = rows(workerDb(), table, recency, `rowid > ${since.worker}`, "rowid");
  const i = rails.findIndex((row, index) => row !== worker[index]);
  if (i === -1 && rails.length === worker.length) return null;
  const at = i === -1 ? rails.length : i;
  return `${table} row added ${at + 1} of ${rails.length} | ${worker.length}:\n      rails  ${rails[at] ?? "(none)"}\n      worker ${worker[at] ?? "(none)"}`;
}

type Entry = { id: number; track_id: number; position: number; created_at: string; updated_at: string };

// A playlist's entries, in position order.
export function entriesOf(path: string, playlistId: number): Entry[] {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const statement = db.prepare(
      "SELECT id, track_id, position, created_at, updated_at FROM playlist_tracks WHERE playlist_id = ? ORDER BY position",
    );
    return statement.all(playlistId) as Entry[];
  } finally {
    db.close();
  }
}

// What a shuffle keeps, on each side: the same entries, tracks and timestamps, positions 1..N, and,
// with two or more entries, a different order than before. Null when both sides hold to it.
export function shuffleDifference(playlistId: number, before: Entry[]): string | null {
  const byId = (entries: Entry[]) =>
    JSON.stringify(
      [...entries]
        .sort((a, b) => a.id - b.id)
        .map((entry) => [entry.id, entry.track_id, entry.created_at, entry.updated_at]),
    );
  const order = (entries: Entry[]) => entries.map((entry) => entry.id).join(",");
  for (const [side, path] of [
    ["rails", RAILS_DB],
    ["worker", workerDb()],
  ] as const) {
    const after = entriesOf(path, playlistId);
    if (byId(after) !== byId(before)) return `${side}: the shuffle changed which entries playlist ${playlistId} holds`;
    if (after.some((entry, index) => entry.position !== index + 1))
      return `${side}: playlist ${playlistId}'s positions aren't 1..${after.length} after the shuffle`;
    if (after.length > 1 && order(after) === order(before))
      return `${side}: the shuffle left playlist ${playlistId} in its order`;
  }
  return null;
}

// Every table both databases hold, by row count and highest rowid, and every autoincrement counter
// they share: each must change by as much on both sides, so a write to a table no case names still
// shows. Changes count from the run's start, since the copies may differ before it (an old parity key).
// The full-text index's own shadow tables are left out: their layout is SQLite's business.
export class TableGuard {
  private readonly tables: string[];
  private readonly railsStart: Map<string, number>;
  private readonly workerStart: Map<string, number>;

  constructor() {
    const rails = tableNames(RAILS_DB);
    this.tables = [...tableNames(workerDb())].filter(
      (name) => rails.has(name) && !name.startsWith("sqlite_") && !/^tracks_search_/.test(name),
    );
    this.railsStart = this.census(RAILS_DB);
    this.workerStart = this.census(workerDb());
  }

  // The first count, rowid or counter that moved differently on the two sides, or null.
  difference(): string | null {
    const rails = this.census(RAILS_DB);
    const worker = this.census(workerDb());
    for (const key of new Set([...rails.keys(), ...worker.keys()])) {
      const railsChange = (rails.get(key) ?? 0) - (this.railsStart.get(key) ?? 0);
      const workerChange = (worker.get(key) ?? 0) - (this.workerStart.get(key) ?? 0);
      if (railsChange !== workerChange) return `${key} changed by ${railsChange} in rails | ${workerChange} in worker`;
    }
    return null;
  }

  private census(path: string): Map<string, number> {
    const db = new DatabaseSync(path, { readOnly: true });
    try {
      const census = new Map<string, number>();
      for (const table of this.tables) {
        const { n, top } = db.prepare(`SELECT COUNT(*) AS n, MAX(rowid) AS top FROM "${table}"`).get() as {
          n: number;
          top: number | null;
        };
        census.set(`${table} rows`, n);
        census.set(`${table} highest rowid`, top ?? 0);
      }
      const counters = db.prepare("SELECT name, seq FROM sqlite_sequence").all() as { name: string; seq: number }[];
      for (const { name, seq } of counters)
        if (this.tables.includes(name)) census.set(`${name} autoincrement counter`, seq);
      return census;
    } finally {
      db.close();
    }
  }
}

function tableNames(path: string): Set<string> {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const rows = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[];
    return new Set(rows.map((row) => row.name));
  } finally {
    db.close();
  }
}
