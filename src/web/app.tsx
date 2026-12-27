import { Hono } from "hono";
import type { Context } from "hono";
import { csrf } from "hono/csrf";
import { hasAccount } from "./accounts";
import { clientIp, overLimit } from "../rest/rate-limit";
import { APP_PAGES } from "./app-pages";
import { downloads } from "./downloads";
import { LoginPage, ProfilePage } from "./pages";
import { library } from "./library";
import { rememberReturnPath, takeReturnPath } from "./return-path";
import { setup } from "./setup";
import { authenticate, endSession, sessionUser, startSession } from "./sessions";

type Web = { Bindings: Env };

export const web = new Hono<Web>();

// Rails::HealthController: a client can check it before it connects.
web.get("/up", (c) => c.html('<!DOCTYPE html><html><body style="background-color: green"></body></html>'));

web.route("/", downloads);

// The React app (web/, built into public/app/), on each of its pages, to a signed-in visitor. A
// visitor who isn't signed in goes to the login page, which brings them back.
for (const page of APP_PAGES) web.get(page, appPage);

web.route("/web", library);

web.route("/setup", setup);

// A library nobody has an account on has nobody to sign in.
web.get("/session/new", async (c) =>
  (await hasAccount(c.env.DB)) ? c.html(<LoginPage />) : c.redirect("/setup", 302),
);

// A form from another site is refused before it can sign anyone in or out.
web.use("/session", csrf());

web.post("/session", async (c) => {
  const form = await c.req.parseBody();
  if (form._method === "delete") return signOut(c);

  const email = String(form.email_address ?? "");
  if (await overLimit(c.env.DB, `session:${clientIp(c)}`, 10, 180))
    return c.html(<LoginPage email={email} alert="Try again later." />, 429);
  const userId = await authenticate(c.env.DB, email, String(form.password ?? ""));
  if (userId === null) return c.html(<LoginPage email={email} alert="Try another email address or password." />, 422);

  await startSession(c, userId);
  return c.redirect(takeReturnPath(c) ?? "/profile", 303);
});

web.delete("/session", signOut);

web.get("/profile", async (c) => {
  const user = await sessionUser(c);
  return user ? c.html(<ProfilePage email={user.email_address} />) : c.redirect("/session/new", 302);
});

async function appPage(c: Context<Web>) {
  if (await sessionUser(c)) return c.env.ASSETS.fetch(new URL("/app/", c.req.url));
  rememberReturnPath(c, new URL(c.req.url).pathname);
  return c.redirect("/session/new", 302);
}

async function signOut(c: Context<Web>) {
  await endSession(c);
  return c.redirect("/session/new", 303);
}
