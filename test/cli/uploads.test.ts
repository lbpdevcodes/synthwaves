import { createHash } from "node:crypto";
import { getEventListeners } from "node:events";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { URL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { SynthwavesApi } from "../../scripts/lib/api.ts";
import { Connection } from "../../scripts/lib/connection.ts";
import { localFile, type LocalFile } from "../../scripts/lib/local-file.ts";
import { ONE_PUT_LIMIT, Uploads } from "../../scripts/lib/uploads.ts";
import { FakeSynthwaves } from "./support/fake-synthwaves.ts";
import { Output, place, scratch } from "./support/files.ts";

const md5 = (text: string) => createHash("md5").update(text).digest("base64");

let server: FakeSynthwaves;
let out: Output;
let controller: AbortController;
let folder: string;
let waits: number[];

beforeEach(async () => {
  server = await FakeSynthwaves.start();
  out = new Output();
  controller = new AbortController();
  folder = scratch();
  waits = [];
});

afterEach(() => void vi.useRealTimers());

function api(host = server.url) {
  return new SynthwavesApi(new Connection(controller.signal), { host, clientId: "bc_id", secretKey: "secret" });
}

function uploads(options: { limit?: number; host?: string } = {}) {
  const wait = async (seconds: number) => void waits.push(seconds);
  return new Uploads(api(options.host), out, { limit: options.limit, wait });
}

const movie = (contents: string, name = "Heat.mkv"): Promise<LocalFile> =>
  localFile(place(folder, name, contents), name, "video/x-matroska");

describe("a file sent in one PUT", () => {
  it("answers the signed id of the blob", async () => {
    expect(await uploads().store(await movie("frames"))).toBe("blob");
  });

  it("describes the file to the server", async () => {
    await uploads().store(await movie("frames"));

    expect(server.json("POST /api/import/direct_uploads")).toEqual([
      { filename: "Heat.mkv", byte_size: 6, checksum: md5("frames"), content_type: "video/x-matroska" },
    ]);
  });

  it("sends the exact bytes with the signed headers and their length, never chunked", async () => {
    server.on("POST /api/import/direct_uploads", {
      status: 201,
      json: {
        signed_id: "blob",
        direct_upload: { url: `${server.url}/storage`, headers: { "Content-MD5": "signed" } },
      },
    });
    const contents = "frame".repeat(600_000);

    await uploads().store(await movie(contents));

    const [put] = server.to("PUT /storage");
    expect(put!.body.toString() === contents).toBe(true);
    expect(put!.headers).toMatchObject({ "content-md5": "signed", "content-length": "3000000" });
    expect(put!.headers).not.toHaveProperty("transfer-encoding");
  });

  it("shows how much has gone up", async () => {
    await uploads().store(await movie("frames"));

    expect(out.text).toBe("\rUploading Heat.mkv: 100%\n");
  });

  it("sends in parts what is over the 100 MB Cloudflare takes in one request", () => {
    expect(ONE_PUT_LIMIT).toBe(100_000_000);
  });

  it("takes a file exactly as large as one upload takes", async () => {
    await uploads({ limit: 6 }).store(await movie("frames"));

    expect(server.to("PUT /storage")).toHaveLength(1);
  });

  it("names storage's reason when it refuses the file", async () => {
    server.on("PUT /storage", {
      status: 403,
      json: { error: "This link has expired, or isn't valid." },
    });

    await expect(uploads().store(await movie("frames"))).rejects.toThrow(
      "storage rejected the upload (403): This link has expired, or isn't valid.",
    );
  });

  it("gives up on a connection that drops, instead of sending the half-read file again", async () => {
    server.on("PUT /storage", "drop");

    await expect(uploads().store(await movie("x".repeat(8_000_000)))).rejects.toThrow(
      /^connection to 127.0.0.1 failed/,
    );
    expect(server.to("PUT /storage")).toHaveLength(1);
  });
});

describe("a file larger than storage takes in one PUT", () => {
  const contents = "a".repeat(10) + "b".repeat(10) + "c".repeat(5);
  const slices = ["a".repeat(10), "b".repeat(10), "c".repeat(5)];
  const store = async () => uploads({ limit: 24 }).store(await movie(contents, "City of God.mp4"));
  const ids = { signed_id: "joined", upload_id: "upload-1" };

  it("goes up in parts, each its own stretch of the file under its own signed headers", async () => {
    expect(await store()).toBe("joined");

    const parts = server.to("PUT /part");
    expect(parts.map((part) => [part.query.partNumber, part.body.toString()])).toEqual([
      ["1", slices[0]],
      ["2", slices[1]],
      ["3", slices[2]],
    ]);
    expect(parts.map((part) => [part.headers["content-length"], part.headers["content-md5"]])).toEqual([
      ["10", md5(slices[0]!)],
      ["10", md5(slices[1]!)],
      ["5", md5(slices[2]!)],
    ]);
    expect(server.to("PUT /storage")).toEqual([]);
  });

  it("has the server sign each part's own size and checksum", async () => {
    await store();

    expect(server.json("POST /api/import/multipart_upload/parts")).toEqual(
      slices.map((slice, at) => ({ ...ids, part_number: at + 1, byte_size: slice.length, checksum: md5(slice) })),
    );
  });

  it("has the server join the parts by the ETags storage gave them", async () => {
    await store();

    expect(server.json("POST /api/import/multipart_upload/completion")).toEqual([
      { ...ids, parts: [1, 2, 3].map((number) => ({ part_number: number, etag: `"etag-${number}"` })) },
    ]);
  });

  it("shows one meter for the whole file", async () => {
    await store();

    const label = "\rUploading City of God.mp4:";
    expect(out.text).toBe(`${label}  40%${label}  80%${label} 100%\n`);
  });

  it("sends a dropped part again on a fresh URL, after a pause", async () => {
    server.on("PUT /part", { headers: { etag: "1" } }, "drop", { headers: { etag: "2" } });

    expect(await store()).toBe("joined");
    expect(server.json("POST /api/import/multipart_upload/parts").map((sent) => sent.part_number)).toEqual([
      1, 2, 2, 3,
    ]);
    expect(waits).toEqual([1]);
  });

  it("gives up on a part after three tries, and has the server throw away the parts", async () => {
    const refused = { status: 500, text: "<html>Internal error</html>" };
    server.on("PUT /part", { headers: { etag: "1" } }, refused);

    await expect(store()).rejects.toThrow(
      "part 2 of City of God.mp4 did not go up after 3 tries: storage rejected the upload (500): no details",
    );
    expect(server.to("DELETE /api/import/multipart_upload").map((request) => request.query)).toEqual([ids]);
    expect(server.to("POST /api/import/multipart_upload/completion")).toEqual([]);
  });

  it("still names the part when throwing the parts away fails too, and says what stays", async () => {
    server.on("PUT /part", { status: 500, text: "" }).on("DELETE /api/import/multipart_upload", { status: 502 });

    await expect(store()).rejects.toThrow(/^part 1 of City of God.mp4 did not go up/);
    expect(out.text).toContain("The parts sent so far stay in storage: throwing away the parts failed (502)");
  });

  it("throws away the parts when it is interrupted, without trying the part again", async () => {
    server.on("PUT /part", { headers: { etag: "1" } }, () => {
      controller.abort(new Error("interrupted"));
      return "stall";
    });

    await expect(store()).rejects.toThrow("interrupted");
    expect(server.to("DELETE /api/import/multipart_upload").map((request) => request.query)).toEqual([ids]);
    expect(server.to("PUT /part")).toHaveLength(2);
    expect(getEventListeners(controller.signal, "abort")).toEqual([]);
  });
});

describe("the server's answers", () => {
  it("names the reason when the credentials are refused", async () => {
    server.on("POST /api/v1/auth/token", { status: 401, json: { error: "Invalid client_id or secret_key" } });

    await expect(uploads().store(await movie("frames"))).rejects.toThrow(
      "authentication failed (401): Invalid client_id or secret_key",
    );
  });

  it("names the reason when it refuses the upload", async () => {
    server.on("POST /api/import/direct_uploads", { status: 422, json: { error: "Byte size is too large" } });

    await expect(uploads().store(await movie("frames"))).rejects.toThrow(
      "direct upload rejected (422): Byte size is too large",
    );
  });

  it("joins a list of errors", async () => {
    server.on("POST /api/import/direct_uploads", { status: 422, json: { errors: ["one", "two"] } });

    await expect(uploads().store(await movie("frames"))).rejects.toThrow("direct upload rejected (422): one, two");
  });

  it("says so when the answer isn't JSON", async () => {
    server.on("POST /api/v1/auth/token", { status: 502, text: "<html>Bad Gateway</html>" });

    await expect(uploads().store(await movie("frames"))).rejects.toThrow(
      "authentication failed (502): the server replied with something other than JSON",
    );
  });

  it("names a server it can't reach", async () => {
    const closed = createServer().listen(0, "127.0.0.1");
    await new Promise((resolve) => closed.once("listening", resolve));
    const { port } = closed.address() as AddressInfo;
    await new Promise((resolve) => closed.close(resolve));

    await expect(uploads({ host: `http://127.0.0.1:${port}` }).store(await movie("frames"))).rejects.toThrow(
      /^connection to 127.0.0.1 failed: connect ECONNREFUSED/,
    );
  });

  it("gives up on a server that goes quiet", async () => {
    server.on("POST /api/v1/auth/token", "stall");
    const connection = new Connection(controller.signal);

    await expect(
      connection.deliver(new URL("/api/v1/auth/token", server.url), { method: "POST", quietMs: 50 }),
    ).rejects.toThrow("connection to 127.0.0.1 failed: no answer for 0.05 seconds");
  });

  it("signs in once, and again before the token's hour is up", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    onTestFinished(() => void vi.useRealTimers());
    server.on("POST /api/v1/auth/token", { json: { token: "first" } }, { json: { token: "second" } });
    const client = uploads();

    await client.store(await movie("frames"));
    await client.store(await movie("frames"));
    vi.advanceTimersByTime(51 * 60 * 1000);
    await client.store(await movie("frames"));

    expect(server.to("POST /api/import/direct_uploads").map((request) => request.headers.authorization)).toEqual([
      "Bearer first",
      "Bearer first",
      "Bearer second",
    ]);
  });
});
