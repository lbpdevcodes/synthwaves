import type { Context } from "hono";
import { asDevice } from "./device";
import { connectDevice, findPlayback, savePlayback } from "./playback";
import { asReport, wrongField } from "./playback-report";

// The same answers for the web app, signed in with its cookie, and the apps, with their token.
type Listening = { Bindings: Env; Variables: { user: { id: number } } };

export const showPlayback = async <E extends Listening>(c: Context<E>) =>
  c.json(await findPlayback(c.env, c.get("user").id));

// For a device with no time to say it over its connection, as when its page closes.
export async function updatePlayback<E extends Listening>(c: Context<E>) {
  const sent = ((await c.req.json().catch(() => null)) ?? {}) as { turn?: number; playback?: object | null };
  const { turn } = sent;
  const playback = sent.playback ?? {};
  const wrong = Number.isInteger(turn) ? wrongField(playback) : "turn";
  if (wrong) return c.json({ error: `${wrong} is missing or wrong` }, 400);
  const counted = await savePlayback(c.env, c.get("user").id, turn!, asReport(playback));
  return counted ? c.body(null, 204) : c.json({ error: "Another device has the turn" }, 409);
}

// A WebSocket to the listener's session, for a device that says who it is.
export async function connectPlayer<E extends Listening>(c: Context<E>) {
  if (c.req.header("upgrade")?.toLowerCase() !== "websocket") return c.json({ error: "Connect with a WebSocket" }, 426);
  if (!asDevice(c.req.query())) return c.json({ error: "device and name are needed" }, 400);
  return connectDevice(c.env, c.get("user").id, c.req.raw);
}
