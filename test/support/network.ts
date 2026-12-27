// Requests the Worker sends out go to `answer` first, and out as usual when that answers null. The
// tests and the Worker share an isolate, so spying on fetch catches the Worker's own requests.
import { vi } from "vitest";

export function fakeNetwork(answer: (request: Request) => Promise<Response | null>): void {
  const realFetch = globalThis.fetch;
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async (input, init) => (await answer(new Request(input, init))) ?? realFetch(input, init),
  );
}
