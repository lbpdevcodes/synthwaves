// Sends every parity case to Rails and to the Worker and reports each one that fails.
//
//   node parity/run.ts [--only subsonic/getAlbum] [--verbose] [--concurrency 4]
//                      [--rails http://127.0.0.1:3037] [--worker http://127.0.0.1:8787]
//
// Exits 1 when any selected case fails. Run parity/setup.ts and parity/start.sh first.
import { existsSync } from "node:fs";
import { parseArgs } from "node:util";
import { Client } from "./client.ts";
import { problemWith } from "./compare.ts";
import { generatedCases } from "./generated.ts";
import { restAuthCases } from "./rest-auth.ts";
import { CASES, type ParityCase } from "./requests.ts";

const { values: options } = parseArgs({
  options: {
    only: { type: "string", multiple: true },
    verbose: { type: "boolean", default: false },
    concurrency: { type: "string", default: "4" },
    rails: { type: "string", default: "http://127.0.0.1:3037" },
    worker: { type: "string", default: "http://127.0.0.1:8787" },
  },
});
if (existsSync("tmp/parity/dirty")) {
  console.error("the databases hold writes from parity/writes.ts. Restore them first:");
  console.error("  parity/stop.sh && parity/state.sh restore && parity/start.sh");
  process.exit(1);
}
const client = Client.fromSetup();

async function check(c: ParityCase): Promise<string | null> {
  try {
    const [rails, worker] = await Promise.all([client.send(options.rails, c), client.send(options.worker, c)]);
    return problemWith(c, rails, worker);
  } catch (error) {
    return `could not run: ${(error as Error).message}`;
  }
}

// "subsonic/getAlbum/59 json" counts under "subsonic/getAlbum".
const surfaceOf = (c: ParityCase) => c.name.split(/[/ ]/).slice(0, 2).join("/");

const selected = [...CASES, ...restAuthCases(), ...generatedCases()].filter(
  (c) => !options.only || options.only.some((prefix) => c.name.startsWith(prefix)),
);
const tally = new Map<string, { pass: number; fail: number }>();
let next = 0;
async function worker() {
  while (next < selected.length) {
    const c = selected[next++]!;
    const problem = await check(c);
    const counts = tally.get(surfaceOf(c)) ?? { pass: 0, fail: 0 };
    counts[problem ? "fail" : "pass"]++;
    tally.set(surfaceOf(c), counts);
    if (problem) console.log(`✗ ${c.name}\n    ${problem}`);
    else if (options.verbose) console.log(`✓ ${c.name}`);
  }
}
await Promise.all(Array.from({ length: Number(options.concurrency) }, worker));

let failures = 0;
console.log("");
for (const [surface, { pass, fail }] of [...tally].sort()) {
  failures += fail;
  console.log(`${fail ? "✗" : "✓"} ${surface}: ${pass}/${pass + fail}`);
}
console.log(`\n${selected.length - failures}/${selected.length} cases pass`);
process.exit(failures ? 1 : 0);
