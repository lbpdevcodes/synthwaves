import { spawn } from "node:child_process";
import { fileURLToPath, URL } from "node:url";

const repo = fileURLToPath(new URL("../../../", import.meta.url));

export interface Finished {
  out: string;
  err: string;
  code: number | null;
}

const CREDENTIALS = { SYNTHWAVES_CLIENT_ID: "bc_id", SYNTHWAVES_SECRET_KEY: "secret" };

// A script run as its user runs it, with an environment of the test's own: a real key or host in the
// developer's shell never reaches it.
export function start(
  script: string,
  args: string[],
  { env = CREDENTIALS as Record<string, string>, cwd = repo } = {},
) {
  // The Worker's vars are declared on ProcessEnv, and none of them belongs here.
  const own = { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR, SYNTHWAVES_HOST: "http://127.0.0.1:9", ...env };
  const child = spawn(process.execPath, [`${repo}${script}`, ...args], {
    cwd,
    env: own as unknown as NodeJS.ProcessEnv,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const text = { out: "", err: "" };
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => (text.out += chunk));
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => (text.err += chunk));
  const finished = new Promise<Finished>((resolve) => child.on("close", (code) => resolve({ ...text, code })));
  return { child, finished };
}

export const run = (script: string, args: string[], options?: Parameters<typeof start>[2]) =>
  start(script, args, options).finished;
