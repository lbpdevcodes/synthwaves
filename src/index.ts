import { Hono } from "hono";
import { importApi } from "./import/app";
import { mcp } from "./mcp/app";
import { restV1 } from "./rest/app";
import { activeStorage } from "./storage/blob-redirect";
import { files } from "./storage/files";
import { backUpDatabase } from "./backup/nightly";
import { runScheduledEnrichment } from "./enrichment/run";
import { purgeRecordedBlobs } from "./storage/purges";
import { subsonic } from "./subsonic/app";
import { web } from "./web/app";
import { forceSsl } from "./web/force-ssl";

// The Durable Object wrangler.jsonc binds as PLAYBACK.
export { PlaybackSession } from "./connect/playback-session";

const app = new Hono<{ Bindings: Env }>();

app.use(forceSsl);
app.route("/rest", subsonic);
app.route("/api/rest", subsonic);
app.route("/api/v1", restV1);
app.route("/api/import", importApi);
app.route("/mcp", mcp);
app.route("/rails/active_storage", activeStorage);
app.route("/files", files);
app.route("/", web);

// The crons in wrangler.jsonc, each with its job. Several can fire in the same minute, each its own run.
const CRONS: Record<string, (env: Env, at: Date) => Promise<void>> = {
  // Every five minutes: the tracks waiting for MusicBrainz and for Apple Music, side by side (src/enrichment).
  "*/5 * * * *": runScheduledEnrichment,
  // Each hour, at :17: the sweep that purges the blobs writes recorded (storage/purges.ts).
  "17 * * * *": (env) => purgeRecordedBlobs(env),
  // Each night at 3: the backup (backup/nightly.ts).
  "0 3 * * *": backUpDatabase,
};

export default {
  fetch: app.fetch,
  scheduled(controller, env, ctx) {
    const job = CRONS[controller.cron];
    if (job) ctx.waitUntil(job(env, new Date(controller.scheduledTime)));
  },
} satisfies ExportedHandler<Env>;
