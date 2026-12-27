import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

const ROOT = join(import.meta.dirname, "../..");

// wrangler.jsonc, comments and all, as an object.
export const wranglerConfig = () =>
  ts.parseConfigFileTextToJson("wrangler.jsonc", readFileSync(join(ROOT, "wrangler.jsonc"), "utf8")).config as {
    name: string;
  } & Record<string, unknown>;

// A config that names one database, for Wrangler's d1 commands, which need its id. It goes in .wrangler/,
// which git ignores.
export function databaseConfig(id: string): string {
  const path = join(ROOT, ".wrangler/database.json");
  mkdirSync(join(ROOT, ".wrangler"), { recursive: true });
  const database = { binding: "DB", database_name: "library", database_id: id, migrations_dir: "../migrations" };
  writeFileSync(path, JSON.stringify({ name: wranglerConfig().name, d1_databases: [database] }));
  return path;
}

// The site's config with its workers.dev address off, beside wrangler.jsonc because its paths are
// relative. The caller deletes it.
export function withoutWorkersDev(): string {
  const path = join(ROOT, "wrangler.no-workers-dev.json");
  writeFileSync(path, JSON.stringify({ ...wranglerConfig(), workers_dev: false }));
  return path;
}
