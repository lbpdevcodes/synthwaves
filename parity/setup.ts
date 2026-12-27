// Prepares both sides of the parity harness from one production snapshot:
//   - tmp/parity/rails.sqlite3, a copy for Rails to run on (Rails may write to it), with
//     tracks_search rebuilt as the import rebuilds it;
//   - a "parity" API key with a known secret, added to that copy and to the local D1;
//   - in both, a duration of 0 for the playable tracks that have none, which Rails can't sum;
//   - tmp/parity/credentials.json with the Subsonic and API key credentials to call both.
// Run after scripts/import-production.ts has loaded the same snapshot into local D1.
//
//   node parity/setup.ts --snapshot tmp/snapshots/production.sqlite3
import bcrypt from "bcryptjs";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";
import { REBUILD_TRACKS_SEARCH } from "../src/lib/search-index.ts";
import { sqlLiteral } from "../src/lib/sql-dump.ts";

const { values: options } = parseArgs({ options: { snapshot: { type: "string" } } });
if (!options.snapshot) throw new Error("--snapshot is required");

const RAILS_DB = "tmp/parity/rails.sqlite3";
const CLIENT_ID = `bc_${"0".repeat(22)}7061726974`; // ends "parit" in hex: easy to spot, 32 hex chars in all

mkdirSync("tmp/parity", { recursive: true });
for (const suffix of ["", "-wal", "-shm"]) rmSync(`${RAILS_DB}${suffix}`, { force: true });
copyFileSync(options.snapshot, RAILS_DB);

const rails = new DatabaseSync(RAILS_DB);
rails.exec(REBUILD_TRACKS_SEARCH); // the same clean index D1 gets, so search compares code, not drift

// Rails answers 500 for any album page or list that holds a playable track with no duration
// (sum(&:duration) can't add nil); the Worker counts it as 0 (SYN-128, pinned by a Vitest test).
// Both copies give those tracks a duration of 0, so every list can be compared around them.
const NO_DURATION = `UPDATE tracks SET duration = 0 WHERE duration IS NULL AND id IN (SELECT record_id FROM
  active_storage_attachments WHERE record_type = 'Track' AND name = 'audio_file');`;
rails.exec(NO_DURATION);
const user = rails
  .prepare(
    `SELECT users.id, email_address, subsonic_password FROM users
     ORDER BY (SELECT count(*) FROM tracks WHERE tracks.user_id = users.id) DESC LIMIT 1`,
  )
  .get() as { id: number; email_address: string; subsonic_password: string };

const secretKey = randomBytes(32).toString("hex");
const now = new Date().toISOString().replace("T", " ").replace("Z", "");
const apiKey = {
  user_id: user.id,
  name: "parity",
  client_id: CLIENT_ID,
  secret_key_digest: bcrypt.hashSync(secretKey, 10),
  created_at: now,
  updated_at: now,
};
const columns = Object.keys(apiKey);
const insert = `INSERT INTO api_keys (${columns.join(", ")}) VALUES (${Object.values(apiKey).map(sqlLiteral).join(", ")});`;
const remove = `DELETE FROM api_keys WHERE client_id = ${sqlLiteral(CLIENT_ID)};`;

rails.exec(remove + insert);
execFileSync(
  "npx",
  ["wrangler", "d1", "execute", "synthwaves", "--local", "--yes", "--command", NO_DURATION + remove + insert],
  {
    stdio: "ignore",
  },
);

writeFileSync(
  "tmp/parity/credentials.json",
  JSON.stringify(
    { email: user.email_address, subsonicPassword: user.subsonic_password, clientId: CLIENT_ID, secretKey },
    null,
    2,
  ),
  { mode: 0o600 },
);
console.log(`parity ready: ${RAILS_DB} for Rails; parity API key in both databases; tmp/parity/credentials.json`);
