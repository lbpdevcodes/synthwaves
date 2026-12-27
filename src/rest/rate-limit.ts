import type { Context } from "hono";

// ActionController's rate_limit: a count per key in a fixed window that opens with the first request.
// Rails keeps it in its cache store; the Worker keeps it in D1, in one atomic upsert.
export async function overLimit(db: D1Database, key: string, limit: number, withinSeconds: number): Promise<boolean> {
  const now = Math.floor(Date.now() / 1000);
  const count = await db
    .prepare(
      `INSERT INTO rate_limits (key, count, expires_at) VALUES (?1, 1, ?2 + ?3)
       ON CONFLICT (key) DO UPDATE SET
         count = CASE WHEN expires_at <= ?2 THEN 1 ELSE count + 1 END,
         expires_at = CASE WHEN expires_at <= ?2 THEN ?2 + ?3 ELSE expires_at END
       RETURNING count`,
    )
    .bind(key, now, withinSeconds)
    .first<number>("count");
  return (count ?? 0) > limit;
}

// request.remote_ip, which rate_limit counts by: the address Cloudflare saw.
export const clientIp = (c: Context) => c.req.header("cf-connecting-ip") ?? null;
