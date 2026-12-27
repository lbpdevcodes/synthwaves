import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { createMiddleware } from "hono/factory";
import { users, type User } from "../db/schema";
import { unauthorized } from "./respond";
import { verifiedClaims } from "./tokens";

export type SignedIn = { Bindings: Env; Variables: { user: User } };

// BaseController#authenticate_with_jwt!: Rails strips every "Bearer " from the header, so a bare
// token passes too. The token's user must still exist.
export const signedIn = createMiddleware<SignedIn>(async (c, next) => {
  const header = c.req.header("authorization");
  if (header === undefined) return unauthorized();

  const claims = await verifiedClaims(c.env, header.replaceAll("Bearer ", ""));
  const user = claims && (await drizzle(c.env.DB).select().from(users).where(eq(users.id, claims.user_id)).get());
  if (!user) return unauthorized();

  c.set("user", user);
  await next();
});
