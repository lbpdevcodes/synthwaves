import type { Context } from "hono";
import { secureCompare } from "../lib/secure-compare";
import { json } from "../rest/respond";
import { clientIp, overLimit } from "../rest/rate-limit";
import { runEnrichment as runEnrichmentWork, type EnrichmentKind } from "./run";
import { activeRun } from "./runs";

type OperatorContext = Context<{ Bindings: Env & { ENRICHMENT_TRIGGER_SECRET?: string } }>;

const RATE_LIMIT = 10;
const RATE_WINDOW_SECONDS = 180;

export async function runEnrichment(c: OperatorContext): Promise<Response> {
  if (await overLimit(c.env.DB, `enrichment_run:${clientIp(c) ?? "unknown"}`, RATE_LIMIT, RATE_WINDOW_SECONDS))
    return json({ error: "Too many requests. Try again later." }, 429);
  const token = c.req.header("authorization")?.replace(/^Bearer /, "") ?? "";
  const secret = c.env.ENRICHMENT_TRIGGER_SECRET ?? "";
  if (!token || !secret || !secureCompare(token, secret)) return json({ error: "Unauthorized" }, 401);
  const kind = await requestedKind(c);
  if (!kind) return json({ error: "Invalid kind" }, 400);
  const kinds = kind === "all" ? ["musicbrainz", "apple_music"] : [kind];
  for (const selected of kinds) {
    if (await activeRun(c.env.DB, selected)) return json({ error: "already_running", kind: selected }, 409);
  }
  c.executionCtx.waitUntil(runEnrichmentWork(c.env, kind));
  return json({ status: "started" }, 202);
}

async function requestedKind(c: OperatorContext): Promise<EnrichmentKind | null> {
  const text = await c.req.text();
  if (!text) return "all";
  try {
    const body: unknown = JSON.parse(text);
    if (!body || typeof body !== "object" || Array.isArray(body)) return null;
    const kind = (body as { kind?: unknown }).kind;
    if (kind === undefined) return "all";
    return kind === "musicbrainz" || kind === "apple_music" || kind === "all" ? kind : null;
  } catch {
    return null;
  }
}
