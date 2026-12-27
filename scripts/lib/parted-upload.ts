import { setTimeout as sleep } from "node:timers/promises";
import type { SynthwavesApi } from "./api.ts";
import { ScriptError } from "./errors.ts";
import { checksumOf, described, openStretch, type LocalFile, type Stretch } from "./local-file.ts";
import type { Meter, Printer } from "./meter.ts";
import { putToStorage, type PresignedPut } from "./storage.ts";

export type Wait = (seconds: number) => Promise<void>;

interface Started {
  signed_id: string;
  upload_id: string;
  part_size: number;
}

interface Part extends Stretch {
  number: number;
}

const ATTEMPTS = 3;
const PATH = "api/import/multipart_upload";

// A file larger than storage takes in one PUT: the server starts the upload and signs each part's PUT,
// storage takes the parts, and the server joins them into the blob it hands back.
export class PartedUpload {
  readonly #api: SynthwavesApi;
  readonly #out: Printer;
  readonly #wait: Wait;

  constructor(api: SynthwavesApi, out: Printer, wait: Wait = (seconds) => sleep(seconds * 1000)) {
    this.#api = api;
    this.#out = out;
    this.#wait = wait;
  }

  async store(file: LocalFile, meter: Meter): Promise<string> {
    const started = await this.#api.post<Started>(PATH, { failure: "upload in parts rejected", body: described(file) });
    try {
      await this.#join(started, file, meter);
    } catch (error) {
      // Ctrl-C included: parts left in storage are billed, and nothing lists them.
      await this.#throwAway(started);
      throw error;
    }
    return started.signed_id;
  }

  async #join(started: Started, file: LocalFile, meter: Meter) {
    const parts = [];
    for (const part of split(file.byteSize, started.part_size)) {
      parts.push({ part_number: part.number, etag: await this.#persist(started, file, part, meter) });
    }
    await this.#api.post(`${PATH}/completion`, {
      failure: "joining the parts failed",
      body: { ...ids(started), parts },
    });
  }

  // A dropped part costs that part, not the file: it goes again, on a URL signed afresh, since the last
  // one may have expired.
  async #persist(started: Started, file: LocalFile, part: Part, meter: Meter): Promise<string> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.#send(started, file, part, meter);
      } catch (error) {
        if (!(error instanceof ScriptError)) throw error;
        if (attempt === ATTEMPTS)
          throw new ScriptError(`${nameOf(part, file)} did not go up after ${ATTEMPTS} tries: ${error.message}`, {
            cause: error,
          });
        await this.#wait(attempt);
      }
    }
  }

  async #send(started: Started, file: LocalFile, part: Part, meter: Meter): Promise<string> {
    const checksum = await checksumOf(openStretch(file, part));
    const target = await this.#api.post<PresignedPut>(`${PATH}/parts`, {
      failure: `${nameOf(part, file)} rejected`,
      body: { ...ids(started), part_number: part.number, byte_size: part.byteSize, checksum },
    });
    const bytes = openStretch(file, part);
    return putToStorage(this.#api.connection, target, bytes, part.byteSize, (sent) => meter.update(part.offset + sent));
  }

  // Best effort: a failure here must not hide why the upload stopped.
  async #throwAway(started: Started) {
    try {
      const query = new URLSearchParams(ids(started)).toString();
      await this.#api.delete(`${PATH}?${query}`, { failure: "throwing away the parts failed" });
    } catch (error) {
      this.#out.write(`The parts sent so far stay in storage: ${(error as Error).message}\n`);
    }
  }
}

const ids = ({ signed_id, upload_id }: Started) => ({ signed_id, upload_id });

const nameOf = (part: Part, file: LocalFile) => `part ${part.number} of ${file.filename}`;

function split(byteSize: number, partSize: number): Part[] {
  return Array.from({ length: Math.ceil(byteSize / partSize) }, (_, at) => ({
    number: at + 1,
    offset: at * partSize,
    byteSize: Math.min(partSize, byteSize - at * partSize),
  }));
}
