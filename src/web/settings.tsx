import { Hono, type Context } from "hono";
import { csrf } from "hono/csrf";
import { clientIp, overLimit } from "../rest/rate-limit";
import { changePassword, passwordTrouble, randomHex, setSubsonicPassword } from "./accounts";
import { createApiKey, listApiKeys, revokeApiKey } from "./api-keys";
import { SettingsPage, type SettingsNews } from "./settings-page";
import { authenticate, endOtherSessions, sessionUser, type SessionUser } from "./sessions";

// The account's own settings: its password, what a Subsonic app signs in with, and API keys. Plain
// forms, as sign-in is.
type Settings = { Bindings: Env; Variables: { user: SessionUser } };
export const settings = new Hono<Settings>();

settings.use("*", csrf());
settings.use("*", async (c, next) => {
  const user = await sessionUser(c);
  if (!user) return c.redirect("/session/new", 302);
  c.set("user", user);
  await next();
  c.header("cache-control", "no-store");
});

settings.get("/", (c) => draw(c));

settings.post("/api_keys", async (c) => {
  const name = (await field(c, "name")).trim();
  if (!name) return draw(c, { alert: "Give the key a name." }, 422);
  return draw(c, { newKey: await createApiKey(c.env.DB, c.get("user").id, name) }, 201);
});

settings.post("/api_keys/:id/revoke", async (c) => {
  await revokeApiKey(c.env.DB, c.get("user").id, Number(c.req.param("id")) || 0);
  return c.redirect("/settings", 303);
});

settings.post("/subsonic_password", async (c) => {
  const password = (await field(c, "subsonic_password")) || randomHex(16);
  const alert = passwordTrouble(password, password);
  if (alert) return draw(c, { alert }, 422);
  await setSubsonicPassword(c.env.DB, c.get("user").id, password);
  return c.redirect("/settings", 303);
});

settings.post("/password", async (c) => {
  const { id, email_address: email } = c.get("user");
  if (await overLimit(c.env.DB, `password:${clientIp(c)}`, 10, 180)) return draw(c, { alert: "Try again later." }, 429);
  if ((await authenticate(c.env.DB, email, await field(c, "current_password"))) !== id)
    return draw(c, { alert: "That isn't your current password." }, 422);
  const password = await field(c, "password");
  const alert = passwordTrouble(password, await field(c, "password_again"));
  if (alert) return draw(c, { alert }, 422);
  await changePassword(c.env.DB, id, password);
  await endOtherSessions(c, id);
  return c.redirect("/settings", 303);
});

const field = async (c: Context<Settings>, name: string) => String((await c.req.parseBody())[name] ?? "");

async function draw(c: Context<Settings>, news: SettingsNews = {}, status: 200 | 201 | 422 | 429 = 200) {
  const user = c.get("user");
  const keys = await listApiKeys(c.env.DB, user.id);
  return c.html(<SettingsPage user={user} server={new URL(c.req.url).origin} keys={keys} {...news} />, status);
}
