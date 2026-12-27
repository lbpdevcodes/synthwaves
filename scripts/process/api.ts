import { SynthwavesApi } from "../lib/api.ts";
import type { LocalFile } from "../lib/local-file.ts";
import { Uploads } from "../lib/uploads.ts";

// The Worker's pending work, as the Mac worker reaches it.

export interface WorkItem {
  id: number;
  kind: string;
  track_id?: number;
  video_id?: number;
  details: unknown;
  file: { url: string; filename: string; content_type: string | null; byte_size: number };
}

const SILENT = { write: () => undefined };

export class WorkApi {
  readonly #api: SynthwavesApi;
  readonly #uploads: Uploads;

  // Every file goes up in one PUT, however large, so storage refuses one over 5 GB.
  constructor(api: SynthwavesApi) {
    this.#api = api;
    this.#uploads = new Uploads(api, SILENT, { limit: Infinity });
  }

  async pending(): Promise<WorkItem[]> {
    return (await this.#api.get<{ work: WorkItem[] }>("api/import/work", { failure: "listing the work failed" })).work;
  }

  report(id: number, result: Record<string, unknown>) {
    return this.#api.post(`api/import/work/${id}`, { failure: "the result was refused", body: result });
  }

  fail(id: number, error: string) {
    return this.#api.post(`api/import/work/${id}/failure`, { failure: "the failure was refused", body: { error } });
  }

  upload(file: LocalFile): Promise<string> {
    return this.#uploads.store(file);
  }
}
