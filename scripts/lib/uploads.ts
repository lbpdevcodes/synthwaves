import { createReadStream } from "node:fs";
import type { SynthwavesApi } from "./api.ts";
import { described, type LocalFile } from "./local-file.ts";
import { Meter, type Printer } from "./meter.ts";
import { PartedUpload, type Wait } from "./parted-upload.ts";
import { putToStorage, type SignedPut } from "./storage.ts";

// Cloudflare takes at most 100 MB in one request on its Free and Pro plans. A larger file goes up in parts.
export const ONE_PUT_LIMIT = 100_000_000;

export interface UploadOptions {
  limit?: number;
  wait?: Wait;
}

// Sends local files to storage, and answers each one's signed blob id, to file it with.
export class Uploads {
  readonly #api: SynthwavesApi;
  readonly #out: Printer;
  readonly #limit: number;
  readonly #parted: PartedUpload;

  constructor(api: SynthwavesApi, out: Printer, { limit = ONE_PUT_LIMIT, wait }: UploadOptions = {}) {
    this.#api = api;
    this.#out = out;
    this.#limit = limit;
    this.#parted = new PartedUpload(api, out, wait);
  }

  store(file: LocalFile): Promise<string> {
    const meter = new Meter(`Uploading ${file.filename}`, file.byteSize, this.#out);
    return file.byteSize <= this.#limit ? this.#storeWhole(file, meter) : this.#parted.store(file, meter);
  }

  async #storeWhole(file: LocalFile, meter: Meter): Promise<string> {
    const { signed_id, direct_upload } = await this.#api.post<{ signed_id: string; direct_upload: SignedPut }>(
      "api/import/direct_uploads",
      { failure: "direct upload rejected", body: described(file) },
    );
    const bytes = createReadStream(file.path);
    await putToStorage(this.#api.connection, direct_upload, bytes, file.byteSize, (sent) => meter.update(sent));
    return signed_id;
  }
}
