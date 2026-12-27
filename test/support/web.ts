// Calls the web app's own pages and routes as its signed-in visitor's browser would.
import { exports } from "cloudflare:workers";
import { env } from "cloudflare:test";
import bcrypt from "bcryptjs";
import { web } from "../../src/web/app";
import { createListener, LISTENER } from "./subsonic";

export const PASSWORD = "correct horse";
export const ORIGIN = "https://example.com";
export const SHELL = '<!DOCTYPE html><div id="root"></div>';

// The listener, able to sign in with PASSWORD.
export async function createVisitor(): Promise<number> {
  const id = await createListener();
  await env.DB.prepare(`UPDATE users SET password_digest = ? WHERE id = ?`)
    .bind(bcrypt.hashSync(PASSWORD, 4), id)
    .run();
  return id;
}

// The paths asked of the built app since the last clear.
export const asked: string[] = [];

// The built app, as the assets binding would serve it: tests never depend on a build.
const assets = {
  fetch: async (input: RequestInfo | URL) => {
    asked.push(new URL(input instanceof Request ? input.url : input).pathname);
    return new Response(SHELL, { headers: { "content-type": "text/html" } });
  },
};

export const open = (path: string, cookie?: string, init: RequestInit = {}, vars: Partial<Env> = {}) =>
  web.request(
    `${ORIGIN}${path}`,
    { ...init, headers: { ...(cookie ? { cookie } : {}), ...(init.headers as Record<string, string>) } },
    { ...env, ASSETS: assets, ...vars },
  );

// A form sent as the site's own page would send it.
export const submit = (
  path: string,
  fields: Record<string, string>,
  { cookie, headers, vars }: { cookie?: string; headers?: Record<string, string>; vars?: Partial<Env> } = {},
) =>
  open(
    path,
    cookie,
    {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/x-www-form-urlencoded", ...headers },
      body: new URLSearchParams(fields).toString(),
    },
    vars,
  );

export const cookieFrom = (response: Response, name: string) =>
  response.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith(`${name}=`))!
    .split(";")[0]!;

export const signIn = (cookie?: string) =>
  exports.default.fetch(`${ORIGIN}/session`, {
    method: "POST",
    redirect: "manual",
    headers: {
      origin: ORIGIN,
      "content-type": "application/x-www-form-urlencoded",
      ...(cookie ? { cookie } : {}),
    },
    body: new URLSearchParams({ email_address: LISTENER.email, password: PASSWORD }).toString(),
  });

export const signedIn = async () => cookieFrom(await signIn(), "session_id");

// A JSON answer to the signed-in visitor.
export async function read<T>(path: string): Promise<T> {
  const response = await open(path, await signedIn());
  if (!response.ok) throw new Error(`${path} answered ${response.status}`);
  return (await response.json()) as T;
}

// A write from the app, sent as its fetch sends one.
export const send = async (method: string, path: string, body?: unknown) =>
  open(path, await signedIn(), {
    method,
    headers: { "content-type": "application/json", origin: ORIGIN },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
