// The Worker's own JSON routes for the app (/web/...), read with the session cookie.
export class SignedOut extends Error {}

export async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, { credentials: "same-origin", headers: { accept: "application/json" }, signal });
  if (response.status === 401) throw new SignedOut();
  if (!response.ok) throw new Error(`${path} answered ${response.status}`);
  return (await response.json()) as T;
}

// A write, which answers nothing worth reading.
export async function send(method: "PUT" | "DELETE" | "POST", path: string, body?: unknown): Promise<void> {
  const response = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    // A position saved as the page closes still arrives.
    keepalive: true,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (response.status === 401) throw new SignedOut();
  if (!response.ok) throw new Error(`${path} answered ${response.status}`);
}

// The session ended: loading the page again sends the visitor to sign in, and back here after.
export function signInAgain(): void {
  window.location.assign(window.location.pathname);
}
