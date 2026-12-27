import { enrichFromAppleMusic } from "./apple-music-enricher";
import { enrichWaitingTracks } from "./enricher";

export type EnrichmentKind = "musicbrainz" | "apple_music" | "all";

// A manual run works after its answer, in waitUntil, which Cloudflare cancels 30 s later. The budget is
// checked between tracks, so 10 s are left for the last one.
const MANUAL_BUDGET_MS = 20_000;

// The two kinds run side by side, so each has the whole budget.
export async function runEnrichment(env: Env, kind: EnrichmentKind = "all"): Promise<void> {
  const budget = { budgetMs: MANUAL_BUDGET_MS };
  await Promise.all([
    kind === "apple_music" ? null : enrichWaitingTracks(env, budget),
    kind === "musicbrainz" ? null : enrichFromAppleMusic(env, budget),
  ]);
}

// The cron has 15 minutes, so its runs keep the usual budget.
export async function runScheduledEnrichment(env: Env): Promise<void> {
  await Promise.all([enrichWaitingTracks(env), enrichFromAppleMusic(env)]);
}
