import { spawn } from "node:child_process";

// Keeps the Mac from sleeping until this script ends. Anywhere else there is no caffeinate, and no need.
export function keepAwake() {
  const child = spawn("caffeinate", ["-i", "-w", String(process.pid)], { stdio: "ignore", detached: true });
  child.on("error", () => undefined);
  child.unref();
}
