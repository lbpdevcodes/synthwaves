// A device connected to the listener's playback session, as the web app connects one.
import { exports } from "cloudflare:workers";
import { vi } from "vitest";
import { ORIGIN, signedIn } from "./web";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a test reads whatever the session said
type Said = any;

export async function dial(path: string, headers: Record<string, string> = {}): Promise<Response> {
  return exports.default.fetch(`${ORIGIN}${path}`, { headers: { upgrade: "websocket", ...headers } });
}

const open: WebSocket[] = [];

// A session outlives its test, so each test hangs up.
export function hangUp(): void {
  for (const socket of open.splice(0)) socket.close();
}

export function listenOn(response: Response) {
  const socket = response.webSocket!;
  const heard: Said[] = [];
  let closed = false;
  socket.addEventListener("message", ({ data }) => void heard.push(data === "pong" ? data : JSON.parse(String(data))));
  socket.addEventListener("close", () => void (closed = true));
  socket.accept();
  open.push(socket);
  return {
    heard,
    say: (message: unknown) => socket.send(typeof message === "string" ? message : JSON.stringify(message)),
    close: () => socket.close(),
    isClosed: () => vi.waitUntil(() => closed),
    // The first message, heard already or still to come, that is like this.
    hears: (like: (said: Said) => boolean): Promise<Said> => vi.waitUntil(() => heard.find(like), { timeout: 1500 }),
  };
}

export async function connect(id: string, name = id, cookie?: string) {
  const path = `/web/playback/live?${new URLSearchParams({ device: id, name })}`;
  const response = await dial(path, { cookie: cookie ?? (await signedIn()), origin: ORIGIN });
  if (response.status !== 101) throw new Error(`${path} answered ${response.status}`);
  return listenOn(response);
}
