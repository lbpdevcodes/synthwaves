import { spawn } from "node:child_process";

export interface Ran {
  code: number | null;
  stdout: string;
  stderr: string;
}

export interface RunOptions {
  // Ctrl-C, which ends the command too.
  signal?: AbortSignal;
  // Takes each line of stdout as it comes; stdout is then not kept.
  onLine?: (line: string) => void;
}

// The last 256 KB of stderr: enough for loudnorm's measurements and the error, while hours of ffmpeg
// progress pass by.
const STDERR_TAIL = 256 * 1024;

// Runs a command to its end, whatever its exit code, and answers its stdout and the tail of its stderr.
// One that can't start rejects with spawn's error (ENOENT when it isn't installed). After Ctrl-C it
// rejects once the command has stopped, so nothing is still writing to a folder about to be deleted.
export function execute(command: string, args: string[], { signal, onLine }: RunOptions = {}): Promise<Ran> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason as Error);
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"], signal });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      stdout += chunk;
      if (!onLine) return;
      const lines = stdout.split("\n");
      stdout = lines.pop()!;
      lines.forEach(onLine);
    });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr = (stderr + chunk).slice(-STDERR_TAIL)));
    child.on("error", (error) => {
      if (!signal?.aborted) reject(error);
    });
    child.on("close", (code) => (signal?.aborted ? reject(signal.reason as Error) : resolve({ code, stdout, stderr })));
  });
}

export const lastLine = (text: string): string => text.trim().split("\n").at(-1)!.trim();
