import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

const ROOT = join(import.meta.dirname, "../..");

// wrangler.jsonc, comments and all, as an object.
export const wranglerConfig = () =>
  ts.parseConfigFileTextToJson("wrangler.jsonc", readFileSync(join(ROOT, "wrangler.jsonc"), "utf8")).config as {
    name: string;
    r2_buckets: { binding: string }[];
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

// wrangler.jsonc with what this one site has otherwise, beside it because its paths are relative. The
// caller deletes it.
export function siteConfig({ workersDev, bucket }: { workersDev: boolean; bucket: string | null }): string {
  const path = join(ROOT, "wrangler.site.json");
  const config = wranglerConfig();
  const buckets = config.r2_buckets.map((own) =>
    bucket && own.binding === "MEDIA" ? { ...own, bucket_name: bucket } : own,
  );
  writeFileSync(path, JSON.stringify({ ...config, workers_dev: workersDev, r2_buckets: buckets }));
  return path;
}
