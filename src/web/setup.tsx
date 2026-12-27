import { createHash, timingSafeEqual } from "node:crypto";
import { Hono, type Context } from "hono";
import { csrf } from "hono/csrf";
import { clientIp, overLimit } from "../rest/rate-limit";
import { createFirstAccount, hasAccount, isEmailAddress, passwordTrouble } from "./accounts";
import { NoSetupCodePage, SetupPage } from "./pages";
import { startSession } from "./sessions";

// A new library's one account. Whoever has the setup code makes it, and then setup is over for good: a
// new site has a public address before its owner first opens it.
type Setup = Context<{ Bindings: Env }>;
export const setup = new Hono<{ Bindings: Env }>();

setup.use("*", csrf());
setup.use("*", async (c, next) => {
  if (await hasAccount(c.env.DB)) return c.redirect("/session/new", 302);
  if (!c.env.SETUP_CODE) return c.html(<NoSetupCodePage />, c.req.method === "GET" ? 200 : 403);
  await next();
});

setup.get("/", (c) => c.html(<SetupPage />));

setup.post("/", async (c) => {
  const form = await c.req.parseBody();
  const field = (name: string) => String(form[name] ?? "");
  const email = field("email_address");
  if (await overLimit(c.env.DB, `setup:${clientIp(c)}`, 10, 180))
    return c.html(<SetupPage email={email} alert="Try again later." />, 429);

  const alert = trouble(c, field);
  if (alert) return c.html(<SetupPage email={email} alert={alert} />, 422);
  const id = await createFirstAccount(c.env.DB, email, field("password"));
  if (id === null) return c.redirect("/session/new", 302);
  await startSession(c, id);
  return c.redirect("/", 303);
});

function trouble(c: Setup, field: (name: string) => string): string | null {
  if (!same(field("code").trim(), c.env.SETUP_CODE)) return "That isn't the setup code.";
  if (!isEmailAddress(field("email_address"))) return "Enter an email address.";
  return passwordTrouble(field("password"), field("password_again"));
}

// Compared by digest, so the time it takes says nothing about the code.
const digest = (text: string) => createHash("sha256").update(text).digest();
const same = (given: string, code: string) => timingSafeEqual(digest(given), digest(code));
