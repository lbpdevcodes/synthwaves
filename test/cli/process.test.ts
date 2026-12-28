import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { clips, hasTools } from "./support/clips.ts";
import { FakeSynthwaves } from "./support/fake-synthwaves.ts";
import { scratch } from "./support/files.ts";
import { run } from "./support/run.ts";

// One pending item, gone from the list once its result or failure is in.
async function serving(kind: string, filename: string, bytes: Buffer) {
  const server = await FakeSynthwaves.start();
  const file = { url: `${server.url}/file`, filename, content_type: null, byte_size: bytes.length };
  server
    .on(
      "GET /api/import/work",
      { json: { work: [{ id: 3, kind, video_id: 7, details: null, file }] } },
      { json: { work: [] } },
    )
    .on("POST /api/import/work/3", { json: {} })
    .on("POST /api/import/work/3/failure", { json: {} })
    .on("GET /file", { bytes });
  return server;
}

const main = "scripts/process/main.ts";

describe.skipIf(!hasTools())("npm run process", () => {
  it("converts a video, uploads it with its thumbnail and reports its details", async () => {
    const server = await serving("convert_video", "Heat.mkv", readFileSync(clips.mpeg4Surround(scratch())));

    const { out, err, code } = await run(main, ["--host", server.url]);

    expect([out, err, code]).toEqual(["Done: convert_video for video 7 (Heat.mkv)\n1 done, 0 failed.\n", "", 0]);
    expect(server.json("POST /api/import/direct_uploads").map((sent) => sent.filename)).toEqual([
      "Heat.mp4",
      "thumbnail.jpg",
    ]);
    expect(server.json("POST /api/import/work/3")[0]).toMatchObject({
      signed_blob_id: "blob",
      thumbnail_signed_blob_id: "blob",
      details: { video_codec: "h264", audio_codec: "aac", audio_channels: 2 },
    });
  });

  it("converts a 10-bit H.264 video to 8-bit, for an Apple TV", async () => {
    const server = await serving("convert_video", "Heat.mp4", readFileSync(clips.h264TenBit(scratch())));

    await run(main, ["--host", server.url]);

    expect(server.json("POST /api/import/work/3")[0]).toMatchObject({
      signed_blob_id: "blob",
      details: { video_codec: "h264", pixel_format: "yuv420p" },
    });
  });

  it("reports a file it can't convert as a failure, and exits 1", async () => {
    const server = await serving("convert_video", "notes.mkv", Buffer.from("not a video"));

    const { out, err, code } = await run(main, ["--host", server.url]);

    expect(server.json("POST /api/import/work/3/failure")[0]!.error).toMatch(/^ffmpeg failed: /);
    expect(err).toMatch(/^Failed: convert_video for video 7 \(notes.mkv\): ffmpeg failed: /);
    expect([out, code]).toEqual(["0 done, 1 failed.\n", 1]);
  });

  it("reports storage's refusal of what it made", async () => {
    const server = await serving("convert_video", "Heat.mkv", readFileSync(clips.mpeg4Surround(scratch())));
    server.on("PUT /storage", { status: 403, text: "" });

    const { code } = await run(main, ["--host", server.url]);

    expect(server.json("POST /api/import/work/3/failure")[0]!.error).toContain("403");
    expect(code).toBe(1);
  });
});
