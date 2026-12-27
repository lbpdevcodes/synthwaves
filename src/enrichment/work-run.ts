import { railsTimestamp } from "../lib/rails-time";
import type { WorkKind } from "../work/queue";
import { claimNext, releaseClaim, ownedStatement, type Claim } from "./claims";
import { acquireRun, releaseRun } from "./runs";

// One bounded pass over a kind of pending_work. Claims make overlapping runners safe; the budget is
// checked between items, as before.
const PER_RUN = 25;
const MAX_TRIES = 10;
export const RUN_BUDGET_MS = 45_000;

export interface WorkResult {
  unavailable?: string;
  statements?: D1PreparedStatement[];
}

export interface WorkRun {
  kind: WorkKind;
  next?: WorkKind;
  budgetMs: number;
  enrich(trackId: number, claim: Claim): Promise<string | null | WorkResult>;
  fail(trackId: number, reason: string, claim: Claim): Promise<D1PreparedStatement[] | void>;
}

export async function runWork(db: D1Database, run: WorkRun): Promise<void> {
  const lease = await acquireRun(db, run.kind);
  if (!lease) return;
  try {
    await runClaimedWork(db, run);
  } finally {
    await releaseRun(db, lease).run();
  }
}

async function runClaimedWork(db: D1Database, run: WorkRun): Promise<void> {
  const started = Date.now();
  for (let processed = 0; processed < PER_RUN; processed += 1) {
    if (Date.now() - started > run.budgetMs) return;
    const claim = await claimNext(db, run.kind);
    if (!claim) return;
    try {
      if (await processClaim(db, run, claim)) return;
    } finally {
      await releaseClaim(db, claim).run();
    }
  }
}

// Apply the outcome and the queue transition together. A stale claim makes every statement a no-op.
async function processClaim(db: D1Database, run: WorkRun, claim: Claim): Promise<boolean> {
  const outcome = outcomeOf(await run.enrich(claim.record_id, claim));
  if (outcome.unavailable && claim.attempts + 1 < MAX_TRIES) {
    await db.batch([retry(db, claim, outcome.unavailable), releaseClaim(db, claim)]);
    return true;
  }
  const fail = async (reason: string) => (await run.fail(claim.record_id, reason, claim)) ?? [];
  if (outcome.unavailable) {
    await complete(db, run, claim, await fail(outcome.unavailable));
    return true;
  }
  try {
    await complete(db, run, claim, outcome.statements);
  } catch (error) {
    // A result that can't be saved fails its track, as Rails' rescue does, or it would hold up the queue.
    await complete(db, run, claim, await fail((error as Error).message));
  }
  return false;
}

async function complete(db: D1Database, run: WorkRun, claim: Claim, changes: D1PreparedStatement[]): Promise<void> {
  await db.batch([
    ...changes,
    ...(run.next ? [followUp(db, run.next, claim)] : []),
    deleteWork(db, claim),
    releaseClaim(db, claim),
  ]);
}

interface Outcome {
  unavailable: string | null;
  statements: D1PreparedStatement[];
}

// String and null results keep the small test runners used by the original queue tests compatible.
function outcomeOf(result: string | null | WorkResult): Outcome {
  if (typeof result === "string") return { unavailable: result, statements: [] };
  if (result === null) return { unavailable: null, statements: [] };
  return { unavailable: result.unavailable ?? null, statements: result.statements ?? [] };
}

function retry(db: D1Database, claim: Claim, reason: string): D1PreparedStatement {
  return ownedStatement(
    db,
    claim,
    `UPDATE "pending_work" SET "attempts" = "attempts" + 1, "last_error" = ?, "updated_at" = ? WHERE "id" = ?`,
    [reason, railsTimestamp(new Date()), claim.id],
  );
}

function deleteWork(db: D1Database, claim: Claim): D1PreparedStatement {
  return ownedStatement(db, claim, `DELETE FROM "pending_work" WHERE "id" = ?`, [claim.id]);
}

function followUp(db: D1Database, kind: WorkKind, claim: Claim): D1PreparedStatement {
  const now = railsTimestamp(new Date());
  return db
    .prepare(
      `INSERT INTO "pending_work" ("kind", "record_type", "record_id", "created_at", "updated_at")
       SELECT ?, 'Track', "id", ?, ? FROM "tracks"
       WHERE "id" = ?
         AND EXISTS (SELECT 1 FROM "enrichment_claims" WHERE "work_id" = ? AND "token" = ?)
         AND NOT EXISTS (
           SELECT 1 FROM "pending_work" WHERE "kind" = ? AND "record_type" = 'Track' AND "record_id" = ?
         )`,
    )
    .bind(kind, now, now, claim.record_id, claim.id, claim.token, kind, claim.record_id);
}
