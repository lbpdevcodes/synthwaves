import type { Context } from "hono";
import { findPlayback, savePlayback } from "./playback";
import { asReport, wrongField } from "./playback-report";

// The same answers for the web app, signed in with its cookie, and the apps, with their token.
type Listening = { Bindings: Env; Variables: { user: { id: number } } };

export const showPlayback = async <E extends Listening>(c: Context<E>) =>
  c.json({ playback: await findPlayback(c.env, c.get("user").id) });

export async function updatePlayback<E extends Listening>(c: Context<E>) {
  const sent = ((await c.req.json().catch(() => null)) ?? {}) as object;
  const wrong = wrongField(sent);
  if (wrong) return c.json({ error: `${wrong} is missing or wrong` }, 400);
  await savePlayback(c.env, c.get("user").id, asReport(sent));
  return c.body(null, 204);
}
