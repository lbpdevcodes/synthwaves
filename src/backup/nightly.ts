import { createHash } from "node:crypto";
import { deleteObject, putObject } from "../storage/bucket";
import { dumpStatements } from "./dump";

// DatabaseBackupJob, at 3am: Rails copies its SQLite file; D1 has no file to copy, and wrangler d1
// export refuses a database with an FTS5 table, so this writes the rows as SQL. It goes to the bucket
// gzipped, as backups/d1/<day>.sql.gz, and the one from a week before goes, so seven are kept (Rails'
// DEFAULT_RETENTION). D1's Time Travel covers the last 30 days besides.
const RETENTION_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

const keyFor = (day: string) => `backups/d1/${day}.sql.gz`;

export async function backUpDatabase(env: Env, at: Date): Promise<void> {
  const day = at.toISOString().slice(0, 10);
  const bytes = await gzipped(env.DB, day);
  await putObject(env, keyFor(day), bytes, "application/gzip", createHash("md5").update(bytes).digest("base64"));
  await deleteObject(env, keyFor(new Date(at.getTime() - RETENTION_DAYS * DAY_MS).toISOString().slice(0, 10)));
}

// The dump, through gzip as it is written: only the compressed bytes are held whole.
async function gzipped(db: D1Database, day: string): Promise<Uint8Array> {
  const gzip = new CompressionStream("gzip");
  const compressed = new Response(gzip.readable).arrayBuffer();
  const writer = gzip.writable.getWriter();
  const encoder = new TextEncoder();
  await writer.write(encoder.encode(header(day)));
  for await (const statement of dumpStatements(db)) await writer.write(encoder.encode(`${statement}\n`));
  await writer.close();
  return new Uint8Array(await compressed);
}

const header = (day: string) =>
  `-- synthwaves D1 backup, ${day}. To restore: make an empty D1 database, apply the migrations
-- (npx wrangler d1 migrations apply DB), gunzip this file, then npx wrangler d1 execute DB --file <it>.
`;
