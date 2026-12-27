// Sends the write cases to Rails and then to the Worker, one at a time and in order. Each passes when
// the answers match, the tables it names match row for row in both databases, and every other table
// they share holds as many rows (parity/tables.ts).
//
//   node parity/writes.ts [--only rest/favorites] [--verbose] [--keep-going]
//
// It stops at the first failure, since every later case runs on data that already differs, unless
// --keep-going. Writes change both databases, so it marks tmp/parity/dirty; parity/run.ts refuses to
// run until the databases are restored:
//
//   parity/stop.sh && parity/state.sh restore && parity/start.sh
import { existsSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";
import { Client, type Answer } from "./client.ts";
import { problemWith } from "./compare.ts";
import {
  RAILS_DB,
  Recency,
  TableGuard,
  appendedDifference,
  entriesOf,
  highestRowid,
  shuffleDifference,
  tableDifference,
  workerDb,
} from "./tables.ts";
import type { WriteCase } from "./requests.ts";
import { writeCases } from "./write-cases.ts";

const DIRTY = "tmp/parity/dirty";
const RESTORE = "parity/stop.sh && parity/state.sh restore && parity/start.sh";

const { values: options } = parseArgs({
  options: {
    only: { type: "string", multiple: true },
    verbose: { type: "boolean", default: false },
    "keep-going": { type: "boolean", default: false },
    rails: { type: "string", default: "http://127.0.0.1:3037" },
    worker: { type: "string", default: "http://127.0.0.1:8787" },
  },
});

if (!existsSync("tmp/parity/saved/rails.sqlite3")) {
  console.error("save the databases first: parity/stop.sh && parity/state.sh save && parity/start.sh");
  process.exit(1);
}
if (existsSync(DIRTY)) {
  console.error(`the databases already hold writes. Restore them: ${RESTORE}`);
  process.exit(1);
}

const selected = writeCases().filter((c) => !options.only || options.only.some((prefix) => c.name.startsWith(prefix)));
const client = Client.fromSetup();
const recency = new Recency(Date.now() - 1000);
const guard = new TableGuard();
writeFileSync(DIRTY, `${new Date().toISOString()}\n`);

const masked = (answer: Answer): Answer =>
  answer.type.includes("json") && answer.body
    ? { ...answer, body: JSON.stringify(recency.mask(JSON.parse(answer.body))) }
    : answer;

// Playlists a case shuffled: each app keeps its own random order, so they stay out of the
// playlist_tracks comparison for the rest of the run.
const shuffled = new Set<number>();
// Each server's answer to the case before, for a case that chains from it.
let last: { rails?: Answer; worker?: Answer } = {};
let passed = 0;
for (const c of selected) {
  let problem: string | null;
  try {
    const before = c.shuffles === undefined ? [] : entriesOf(RAILS_DB, c.shuffles);
    if (c.shuffles !== undefined && JSON.stringify(entriesOf(workerDb(), c.shuffles)) !== JSON.stringify(before))
      throw new Error(`playlist ${c.shuffles} differs before the shuffle`);
    if (c.before)
      for (const path of [RAILS_DB, workerDb()]) {
        const db = new DatabaseSync(path);
        db.exec(c.before);
        db.close();
      }
    const indexed = {
      rails: highestRowid(RAILS_DB, "tracks_search"),
      worker: highestRowid(workerDb(), "tracks_search"),
    };
    const rails = await client.send(options.rails, chained(c, last.rails));
    const worker = await client.send(options.worker, chained(c, last.worker));
    last = { rails, worker };
    if (c.upload) for (const answer of [rails, worker]) await putDirectUpload(answer, c.upload);
    if (c.shuffles !== undefined) shuffled.add(c.shuffles);
    const unshuffled = (table: string) =>
      table === "playlist_tracks" && shuffled.size ? `playlist_id NOT IN (${[...shuffled].join(", ")})` : "1";
    problem =
      problemWith(c, masked(rails), masked(worker)) ??
      c.tables
        .map((table) => tableDifference(table, recency, unshuffled(table)))
        .find((difference) => difference !== null) ??
      (c.shuffles === undefined ? null : shuffleDifference(c.shuffles, before)) ??
      appendedDifference("tracks_search", indexed, recency) ??
      guard.difference();
  } catch (error) {
    problem = `could not run: ${(error as Error).message}`;
  }
  if (!problem) {
    passed++;
    if (options.verbose) console.log(`✓ ${c.name}`);
    continue;
  }
  console.log(`✗ ${c.name}\n    ${problem}`);
  if (!options["keep-going"]) break;
}

console.log(`\n${passed}/${selected.length} write cases pass. The databases hold the writes: ${RESTORE}`);
process.exit(passed === selected.length ? 0 : 1);

// The case as one server gets it: the key it chains from, read from that server's previous answer.
function chained(c: WriteCase, previous: Answer | undefined): WriteCase {
  if (!c.chain) return c;
  if (!previous?.type.includes("json")) throw new Error(`${c.name} chains from an answer that isn't JSON`);
  const value = (JSON.parse(previous.unmasked) as Record<string, unknown>)[c.chain.from];
  if (typeof value !== "string") throw new Error(`${c.name} chains from a missing ${c.chain.from}`);
  if (c.json !== undefined) return { ...c, json: { ...(c.json as object), [c.chain.param]: value } };
  return { ...c, params: { ...c.params, [c.chain.param]: value } };
}

// The PUT a client sends to the URL a direct upload answered.
async function putDirectUpload(answer: Answer, base64: string): Promise<void> {
  const { direct_upload } = JSON.parse(answer.unmasked) as {
    direct_upload: { url: string; headers: Record<string, string> };
  };
  const response = await fetch(direct_upload.url, {
    method: "PUT",
    headers: direct_upload.headers,
    body: Buffer.from(base64, "base64"),
  });
  if (!response.ok) throw new Error(`the direct upload's PUT answered ${response.status}`);
}
