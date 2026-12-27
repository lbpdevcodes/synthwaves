import { statSync } from "node:fs";
import { parseArgs, type ParseArgsOptionsConfig } from "node:util";
import type { Account } from "../lib/api.ts";
import { ScriptError } from "../lib/errors.ts";

// What the import commands share: how they start, stop, read their options and say what went wrong.

export interface Script {
  name: string;
  usage: string;
  // Answers the exit code.
  main(argv: string[], signal: AbortSignal): Promise<number>;
}

// Runs the script to its end. A ScriptError is its user's to read: one line, and exit 1. The first
// Ctrl-C stops the work, so uploads in parts are thrown away and temporary files deleted; a second one
// ends the script at once.
export async function runScript({ name, usage, main }: Script): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes("--help") || argv.includes("-h")) return void process.stdout.write(usage);
  const controller = new AbortController();
  process.once("SIGINT", () => controller.abort(new Error("interrupted")));
  try {
    process.exitCode = await main(argv, controller.signal);
  } catch (error) {
    if (!controller.signal.aborted && !(error instanceof ScriptError)) throw error;
    console.error(`${name}: ${controller.signal.aborted ? "interrupted" : (error as Error).message}`);
    process.exitCode = controller.signal.aborted ? 130 : 1;
  }
}

// parseArgs, with a bad option a ScriptError.
export function readOptions<const T extends ParseArgsOptionsConfig>(args: string[], options: T) {
  try {
    return parseArgs({ args, options, allowPositionals: true, strict: true });
  } catch (error) {
    throw new ScriptError((error as Error).message, { cause: error });
  }
}

export function integerOption(option: string, value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  if (!/^[-+]?\d+$/.test(value)) throw new ScriptError(`invalid argument: --${option} ${value}`);
  return Number(value);
}

export function choiceOption(option: string, value: string | undefined, choices: string[]): string | undefined {
  if (value === undefined || choices.includes(value)) return value;
  throw new ScriptError(`invalid argument: --${option} ${value}`);
}

export const HOST = process.env.SYNTHWAVES_HOST ?? "https://synthwaves.fm";

// The API key, from the options when the command takes them, else from the environment.
export function accountFor(host: string, given: { clientId?: string; secretKey?: string } = {}): Account {
  const clientId = given.clientId || process.env.SYNTHWAVES_CLIENT_ID;
  const secretKey = given.secretKey || process.env.SYNTHWAVES_SECRET_KEY;
  if (clientId && secretKey) return { host, clientId, secretKey };
  throw new ScriptError(
    "set SYNTHWAVES_CLIENT_ID and SYNTHWAVES_SECRET_KEY (make an API key on your library's /settings page)",
  );
}

export const isFile = (path: string): boolean => statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;
export const isFolder = (path: string): boolean => statSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false;
