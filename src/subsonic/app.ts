import { Hono } from "hono";
import { authenticate } from "./authentication";
import { railsErrorResponse } from "../rest/rails-params";
import { failure, render, SubsonicError } from "./envelope";
import { METHODS, type Method, type Request } from "./methods";
import type { XmlHash } from "./xml";
import { SubsonicParams } from "./params";

export const subsonic = new Hono<{ Bindings: Env }>();
subsonic.onError(railsErrorResponse);

// Every method answers GET and POST, with or without ".view".
subsonic.on(["GET", "POST"], "/:method", async (c) => {
  const method = METHODS.get(c.req.param("method").replace(/\.view$/, ""));
  if (!method) return c.notFound();

  const params = await SubsonicParams.from(c.req);
  const user = await authenticate(c.env.DB, params);
  const body = user
    ? await answer(method, { db: c.env.DB, env: c.env, origin: new URL(c.req.url).origin, user, params })
    : failure(40, "Wrong username or password");
  return body instanceof Response ? body : render(body, params.get("f"));
});

async function answer(method: Method, request: Request): Promise<XmlHash | Response> {
  try {
    return await method(request);
  } catch (error) {
    if (error instanceof SubsonicError) return failure(error.code, error.message);
    throw error;
  }
}
