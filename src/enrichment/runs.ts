import { railsTimestamp } from "../lib/rails-time";

// A run that Cloudflare cuts off never releases its lease, and blocks its kind until this passes. A run that
// outlives it does no harm: its claims (claims.ts) keep it from overwriting a newer result.
export const RUN_LEASE_MS = 2 * 60_000;

export interface RunLease {
  kind: string;
  token: string;
}

const timestamp = (at: number) => railsTimestamp(new Date(at));

export async function acquireRun(db: D1Database, kind: string): Promise<RunLease | null> {
  const token = crypto.randomUUID();
  const now = Date.now();
  const [, inserted] = await db.batch([
    db.prepare(`DELETE FROM "enrichment_runs" WHERE "expires_at" <= ?`).bind(timestamp(now)),
    db
      .prepare(
        `INSERT OR IGNORE INTO "enrichment_runs" ("kind", "token", "expires_at")
         VALUES (?, ?, ?) RETURNING "kind"`,
      )
      .bind(kind, token, timestamp(now + RUN_LEASE_MS)),
  ]);
  return inserted?.results.length ? { kind, token } : null;
}

export async function activeRun(db: D1Database, kind: string): Promise<boolean> {
  const row = await db
    .prepare(`SELECT 1 FROM "enrichment_runs" WHERE "kind" = ? AND "expires_at" > ?`)
    .bind(kind, timestamp(Date.now()))
    .first();
  return row !== null;
}

export function releaseRun(db: D1Database, lease: RunLease): D1PreparedStatement {
  return db.prepare(`DELETE FROM "enrichment_runs" WHERE "kind" = ? AND "token" = ?`).bind(lease.kind, lease.token);
}
