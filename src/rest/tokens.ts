import { sign, verify } from "hono/utils/jwt/jwt";

// JWTService: HS256, an hour long. The Worker signs with its own secret, so a token Rails minted is
// refused once; the apps mint again on a 401.
const LIFETIME = 3600;

export interface Claims {
  user_id: number;
  api_key_id?: number;
}

export async function mintToken(env: Env, claims: Claims) {
  const exp = Math.floor(Date.now() / 1000) + LIFETIME;
  return { token: await sign({ ...claims, exp }, env.SECRET_KEY_BASE, "HS256"), expires_in: LIFETIME };
}

// The claims of a token this Worker signed that hasn't expired, else null. Anything else, a token
// that isn't one included, is null.
export async function verifiedClaims(env: Env, token: string): Promise<Claims | null> {
  try {
    return (await verify(token, env.SECRET_KEY_BASE, "HS256")) as unknown as Claims;
  } catch {
    return null;
  }
}
