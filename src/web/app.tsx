import { Hono } from "hono";
import type { Context } from "hono";
import { csrf } from "hono/csrf";
import { hasAccount } from "./accounts";
import { clientIp, overLimit } from "../rest/rate-limit";
import { APP_PAGES } from "./app-pages";
import { downloads } from "./downloads";
import { LandingPage } from "./landing-page";
import { LoginPage } from "./pages";
import { library } from "./library";
import { PrivacyPage } from "./privacy-page";
import { rememberReturnPath, takeReturnPath } from "./return-path";
import { settings } from "./settings";
import { setup } from "./setup";
import { authenticate, endSession, sessionUser, startSession } from "./sessions";

type Web = { Bindings: Env };

export const web = new Hono<Web>();

// Rails::HealthController: a client can check it before it connects.
web.get("/up", (c) => c.html('<!DOCTYPE html><html><body style="background-color: green"></body></html>'));

web.route("/", downloads);

// Where a site turns it on, a visitor who isn't signed in meets the landing page. Signed in, the same
// address is the app, so no browser may keep the page.
web.get("/", async (c, next) => {
  if (c.env.LANDING_PAGE !== "on" || (await sessionUser(c))) return next();
  c.header("Cache-Control", "private, no-store");
  return c.html(<LandingPage origin={new URL(c.req.url).origin} />);
});

// synthwaves.fm's own policy, which the iPhone app's App Store listing links to. A self-hosted library has none.
web.get("/privacy", (c) =>
  c.env.LANDING_PAGE === "on" ? c.html(<PrivacyPage origin={new URL(c.req.url).origin} />) : c.notFound(),
);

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
  return c.redirect(takeReturnPath(c) ?? "/", 303);
});

web.delete("/session", signOut);

web.route("/settings", settings);
web.get("/profile", (c) => c.redirect("/settings", 302));

async function appPage(c: Context<Web>) {
  if (await sessionUser(c)) return c.env.ASSETS.fetch(new URL("/app/", c.req.url));
  rememberReturnPath(c, new URL(c.req.url).pathname);
  return c.redirect("/session/new", 302);
}

async function signOut(c: Context<Web>) {
  await endSession(c);
  return c.redirect("/session/new", 303);
}
