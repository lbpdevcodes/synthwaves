// A headless Chromium driven over the DevTools protocol, with no browser package: Node's own fetch and
// WebSocket are enough. Used by check-playback.ts and
// check-layout.ts, which can run side by side: each takes its own port.
import { spawn, type ChildProcess } from "node:child_process";
import { globSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Playwright's newest cached headless shell, if nothing else is named in CHROME.
function cachedChrome(): string {
  const cache = join(process.env.HOME ?? "", "Library/Caches/ms-playwright");
  const shells = globSync("chromium_headless_shell-*/*/chrome-headless-shell", { cwd: cache });
  const newest = shells.toSorted((a, b) => a.localeCompare(b, "en", { numeric: true })).at(-1);
  if (!newest) throw new Error("no headless Chromium in Playwright's cache: set CHROME to one");
  return join(cache, newest);
}

type Params = Record<string, unknown>;
type Handler = (params: Params) => void;

export class Browser {
  #chrome: ChildProcess;
  #socket: WebSocket;
  #next = 0;
  #waiting = new Map<number, (message: { result?: unknown; error?: { message: string } }) => void>();
  #handlers = new Map<string, Handler>();
  readonly exceptions: string[] = [];

  private constructor(chrome: ChildProcess, socket: WebSocket) {
    this.#chrome = chrome;
    this.#socket = socket;
    socket.addEventListener("message", ({ data }) => {
      const message = JSON.parse(String(data));
      if (message.id !== undefined) {
        this.#waiting.get(message.id)?.(message);
        this.#waiting.delete(message.id);
      } else if (message.method === "Runtime.exceptionThrown")
        this.exceptions.push(String(message.params.exceptionDetails.exception?.description ?? "").slice(0, 300));
      else this.#handlers.get(message.method)?.(message.params);
    });
  }

  // Without autoplay allowed, as a real browser is: only a real click starts playback.
  static async start(port = 9333 + (process.pid % 500)): Promise<Browser> {
    const profile = mkdtempSync(join(tmpdir(), "synthwaves-browser-"));
    const chrome = spawn(
      process.env.CHROME ?? cachedChrome(),
      [`--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "about:blank"],
      { stdio: "ignore" },
    );
    let targets: { type: string; webSocketDebuggerUrl: string }[] | null = null;
    for (let i = 0; i < 50 && !targets; i++) {
      await new Promise((resolve) => setTimeout(resolve, 200));
      targets = await fetch(`http://127.0.0.1:${port}/json/list`)
        .then((response) => response.json() as Promise<typeof targets>)
        .catch(() => null);
    }
    const page = targets?.find((target) => target.type === "page");
    if (!page) throw new Error(`no browser answered on port ${port}: set CHROME to a Chromium`);
    const socket = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve) => socket.addEventListener("open", resolve));
    const browser = new Browser(chrome, socket);
    await browser.send("Page.enable");
    await browser.send("Runtime.enable");
    return browser;
  }

  send(method: string, params: Params = {}): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const id = ++this.#next;
      this.#waiting.set(id, (message) =>
        message.error ? reject(new Error(`${method}: ${message.error.message}`)) : resolve(message.result),
      );
      this.#socket.send(JSON.stringify({ id, method, params }));
    });
  }

  on(method: string, handler: Handler): void {
    this.#handlers.set(method, handler);
  }

  go(url: string): Promise<unknown> {
    return this.send("Page.navigate", { url });
  }

  // An expression's value. It must be plain data: a DOM node can't come back by value.
  async eval<T>(expression: string): Promise<T> {
    const { result, exceptionDetails } = (await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    })) as { result: { value: T }; exceptionDetails?: { text: string } };
    if (exceptionDetails) throw new Error(`${expression}: ${exceptionDetails.text}`);
    return result.value;
  }

  async waitFor(expression: string, ms = 20_000): Promise<void> {
    const until = Date.now() + ms;
    while (!(await this.eval<boolean>(`!!(${expression})`).catch(() => false))) {
      if (Date.now() > until) throw new Error(`timed out waiting for ${expression}`);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  // A real click, which carries the user activation a script's click() lacks.
  async click(element: string): Promise<void> {
    const { x, y } = await this.eval<{ x: number; y: number }>(
      `(() => { const r = (${element}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`,
    );
    for (const type of ["mouseMoved", "mousePressed", "mouseReleased"])
      await this.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  }

  size(width: number, height: number): Promise<unknown> {
    return this.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  }

  close(): void {
    this.#socket.close();
    this.#chrome.kill();
  }
}
