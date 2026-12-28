import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, dirname } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { Encoder, PassThrough } from "../../scripts/import/encoder.ts";
import { VideoTools } from "../../scripts/import/video-tools.ts";
import { ScriptError } from "../../scripts/lib/errors.ts";
import { clips, detailsOf, hasTools, pixelFormatOf, strategyOf, streamHash } from "./support/clips.ts";
import { Output, place, scratch, tool } from "./support/files.ts";

describe.skipIf(!hasTools())("Encoder", () => {
  let folder: string;
  let out: Output;
  const encoder = (paths = {}) => new Encoder(new VideoTools(paths), out);

  beforeEach(() => {
    folder = scratch();
    out = new Output();
  });

  it("hands over an H.264, stereo AAC MP4 as it is", async () => {
    const clip = clips.h264(folder);

    expect(await encoder().prepare(clip, async (path) => path)).toBe(clip);
  });

  it("converts only the sound of an H.264 file with surround sound", async () => {
    const clip = clips.surround(folder);

    await encoder().prepare(clip, async (path) => {
      expect(detailsOf(path)).toMatchObject({ audio_codec: "aac", audio_channels: 2 });
      expect(streamHash(path, "v")).toBe(streamHash(clip, "v"));
    });
    expect.assertions(2);
  });

  it("repackages an H.264, stereo AAC Matroska file without converting either stream", async () => {
    const clip = clips.matroska(folder);

    await encoder().prepare(clip, async (path) => {
      expect(detailsOf(path).container).toContain("mp4");
      expect([streamHash(path, "v"), streamHash(path, "a")]).toEqual([streamHash(clip, "v"), streamHash(clip, "a")]);
    });
    expect.assertions(2);
  });

  it.each(["hevcTenBit", "h264TenBit"] as const)(
    "makes a 10-bit picture 8-bit, for an Apple TV (%s)",
    async (shape) => {
      const clip = clips[shape](folder);

      expect(pixelFormatOf(clip)).toBe("yuv420p10le");
      expect(await encoder().prepare(clip, async (path) => pixelFormatOf(path))).toBe("yuv420p");
    },
  );

  it("names the copy after the source", async () => {
    expect(await encoder().prepare(clips.mpeg4Surround(folder), async (path) => basename(path))).toBe("clip.mp4");
  });

  it.each(["mpeg4Surround", "ac3", "surround", "matroska", "h264TenBit"] as const)(
    "leaves the server nothing to convert (%s)",
    async (shape) => {
      const clip = clips[shape](folder);

      expect(strategyOf(clip)).not.toBe("none");
      expect(await encoder().prepare(clip, async (path) => strategyOf(path))).toBe("none");
    },
  );

  it("shows how far the encoding has got", async () => {
    await encoder().prepare(clips.mpeg4Surround(folder), async () => undefined);

    expect(out.text).toMatch(/^\rEncoding clip.mkv:[^]*100%\n$/);
  });

  it("deletes the copy once the upload is over, even when the upload fails", async () => {
    let copy = "";
    const upload = async (path: string) => {
      copy = path;
      throw new ScriptError("storage rejected the upload (403): AccessDenied");
    };

    await expect(encoder().prepare(clips.mpeg4Surround(folder), upload)).rejects.toThrow("AccessDenied");
    expect([copy === "", existsSync(dirname(copy))]).toEqual([false, false]);
  });

  it("leaves the source as it was", async () => {
    const clip = clips.mpeg4Surround(folder);
    const state = () => [statSync(clip).mtimeMs, createHash("md5").update(readFileSync(clip)).digest("hex")];
    const before = state();

    await encoder().prepare(clip, async () => undefined);

    expect(state()).toEqual(before);
  });

  it("names a file ffprobe can't read as a video", async () => {
    const notes = place(folder, "notes.mkv", "not a video");

    await expect(encoder().prepare(notes, async () => undefined)).rejects.toThrow(
      `could not read ${notes} as a video: Invalid data found when processing input`,
    );
  });

  it("names ffmpeg's own reason when the encoding fails", async () => {
    const script = `echo "[aac @ 0x1] Unsupported channel layout" >&2; echo "Conversion failed!" >&2; exit 1`;
    const failing = encoder({ ffmpeg: tool(folder, "failing-ffmpeg", script) });

    await expect(failing.prepare(clips.mpeg4Surround(folder), async () => undefined)).rejects.toThrow(
      "encoding clip.mkv failed (exit 1): [aac @ 0x1] Unsupported channel layout",
    );
  });

  it.each(["ffmpeg", "ffprobe"])("says how to get %s when it isn't installed", async (name) => {
    const missing = encoder({ [name]: `no-such-${name}` });

    await expect(missing.prepare(clips.mpeg4Surround(folder), async () => undefined)).rejects.toThrow(
      `no-such-${name} is not installed: install ffmpeg (brew install ffmpeg), or pass --no-encode to let the server convert the video`,
    );
  });

  it("stops ffmpeg when it is interrupted, and deletes the copy it was writing", async () => {
    const controller = new AbortController();
    const slow = tool(
      folder,
      "slow-ffmpeg",
      `for last; do :; done; echo "$last" > "${folder}/copy"; touch "$last"; exec sleep 30`,
    );
    const tools = new VideoTools({ ffmpeg: slow, signal: controller.signal });
    const running = new Encoder(tools, out).prepare(clips.mpeg4Surround(folder), async () => undefined);
    const stopped = expect(running).rejects.toThrow("interrupted");
    await expect.poll(() => existsSync(`${folder}/copy`)).toBe(true);

    controller.abort(new Error("interrupted"));

    await stopped;
    expect(existsSync(dirname(readFileSync(`${folder}/copy`, "utf8").trim()))).toBe(false);
  });

  describe("readyDetails", () => {
    it("describes a file the server keeps, and hands over its JPEG thumbnail to be stored", async () => {
      const stored: unknown[] = [];

      const sent = await encoder().readyDetails(clips.h264(folder), async (path) => {
        stored.push([basename(path), [...readFileSync(path).subarray(0, 2)]]);
        return "thumbnail-id";
      });

      expect(stored).toEqual([["thumbnail.jpg", [0xff, 0xd8]]]);
      expect(sent).toMatchObject({
        thumbnail_signed_blob_id: "thumbnail-id",
        details: { video_codec: "h264", audio_codec: "aac", audio_channels: 2, width: 320, height: 240 },
      });
    });

    it("sends nothing for a file the server would still convert", async () => {
      expect(await encoder().readyDetails(clips.surround(folder), async () => "never")).toEqual({});
    });

    it("leaves both to the server when it can't make the thumbnail, and says why", async () => {
      const ffmpeg = tool(folder, "failing-ffmpeg", `echo 'thumbnail.jpg: No space left on device' >&2; exit 1`);

      expect(await encoder({ ffmpeg }).readyDetails(clips.h264(folder), async () => "never")).toEqual({});
      expect(out.text).toBe("The server will make the thumbnail: thumbnail.jpg: No space left on device\n");
    });

    it("deletes the thumbnail once it has been stored", async () => {
      let thumbnail = "";
      await encoder().readyDetails(clips.h264(folder), async (path) => (thumbnail = path));

      expect([thumbnail === "", existsSync(thumbnail)]).toEqual([false, false]);
    });

    it("is what --no-encode skips", async () => {
      expect(await new PassThrough().readyDetails()).toEqual({});
    });
  });
});
