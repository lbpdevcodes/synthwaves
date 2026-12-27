// npm run deploy: migrates and deploys this site, in the account Wrangler is signed in to. In a build on
// Cloudflare, the Worker is the one the repo is connected to, whatever wrangler.jsonc calls it.
//
//   WORKERS_DEV=off npm run deploy   # with no workers.dev address, for a site on its own domain
import { spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import { databaseConfig, withoutWorkersDev, wranglerConfig } from "./config.ts";
import { deploySite, type Ran } from "./deploy-site.ts";

// Lookups are read; a deploy and a migration show their progress as they go.
function wrangler(args: string[], stdio: "pipe" | "inherit" = "pipe"): Ran {
  const { status, stdout, stderr, error } = spawnSync("npx", ["wrangler", ...args], { stdio, encoding: "utf8" });
  if (error) throw error;
  return { status, stdout: stdout ?? "", stderr: stderr ?? "" };
}

const config = process.env.WORKERS_DEV === "off" ? withoutWorkersDev() : null;
try {
  deploySite({
    worker: process.env.WRANGLER_CI_OVERRIDE_NAME ?? wranglerConfig().name,
    wrangler: (args) =>
      args[0] === "deploy" ? wrangler([...args, ...(config ? ["--config", config] : [])], "inherit") : wrangler(args),
    migrate: (id) =>
      wrangler(["d1", "migrations", "apply", "DB", "--remote", "--config", databaseConfig(id)], "inherit"),
  });
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
} finally {
  if (config) rmSync(config, { force: true });
}
