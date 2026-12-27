import { railsTimestamp } from "../lib/rails-time";

export const CLAIM_LEASE_MS = 5 * 60_000;

export interface Claim {
  id: number;
  record_id: number;
  attempts: number;
  token: string;
}

const timestamp = (at: number) => railsTimestamp(new Date(at));

export async function claimNext(db: D1Database, kind: string): Promise<Claim | null> {
  const token = crypto.randomUUID();
  const now = Date.now();
  const [, inserted] = await db.batch([
    db.prepare(`DELETE FROM "enrichment_claims" WHERE "expires_at" <= ?`).bind(timestamp(now)),
    db
      .prepare(
        `INSERT OR IGNORE INTO "enrichment_claims" ("work_id", "token", "expires_at")
       SELECT "id", ?, ? FROM "pending_work"
       WHERE "kind" = ? AND NOT EXISTS (
         SELECT 1 FROM "enrichment_claims" WHERE "work_id" = "pending_work"."id"
       )
       ORDER BY "attempts", "id" LIMIT 1
       RETURNING "work_id"`,
      )
      .bind(token, timestamp(now + CLAIM_LEASE_MS), kind),
  ]);
  const claimed = inserted?.results[0] as { work_id?: number } | undefined;
  if (!claimed?.work_id) return null;
  const work = await db
    .prepare(`SELECT "id", "record_id", "attempts" FROM "pending_work" WHERE "id" = ?`)
    .bind(claimed.work_id)
    .first<Omit<Claim, "token">>();
  return work ? { ...work, token } : null;
}

export function releaseClaim(db: D1Database, claim: Claim): D1PreparedStatement {
  return db.prepare(`DELETE FROM "enrichment_claims" WHERE "work_id" = ? AND "token" = ?`).bind(claim.id, claim.token);
}

// Append an ownership predicate to an UPDATE, DELETE, or SELECT-based INSERT. The caller supplies any
// existing WHERE clause; the final two binds are the work id and claim token.
export function ownedStatement(db: D1Database, claim: Claim, sql: string, values: unknown[] = []): D1PreparedStatement {
  return db
    .prepare(`${sql} AND EXISTS (SELECT 1 FROM "enrichment_claims" WHERE "work_id" = ? AND "token" = ?)`)
    .bind(...values, claim.id, claim.token);
}
