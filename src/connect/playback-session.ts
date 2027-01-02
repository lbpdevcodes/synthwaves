import { DurableObject } from "cloudflare:workers";
import type { PlaybackReport } from "./playback-report";

const KEY = "playback";

// A device's last report, with when it came, in milliseconds.
export interface SavedPlayback extends PlaybackReport {
  saved_at: number;
}

// What one listener plays, whichever device they play it on. There is one of these for each user, named
// by the user's id, so everything about it happens in one place and in order.
export class PlaybackSession extends DurableObject<Env> {
  save(report: PlaybackReport): void {
    this.ctx.storage.kv.put<SavedPlayback>(KEY, { ...report, saved_at: Date.now() });
  }

  saved(): SavedPlayback | null {
    return this.ctx.storage.kv.get<SavedPlayback>(KEY) ?? null;
  }
}
