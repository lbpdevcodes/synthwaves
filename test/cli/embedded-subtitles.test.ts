import { mkdirSync, readFileSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { EmbeddedSubtitles } from "../../scripts/import/embedded-subtitles.ts";
import { VideoTools } from "../../scripts/import/video-tools.ts";
import { subtitleName } from "../../src/videos/subtitle-filename.ts";
import { hasTools, withSubtitles, type Track } from "./support/clips.ts";
import { scratch, tool } from "./support/files.ts";

const ENGLISH = { language: "eng", title: "English", text: "Hello" };
const SDH = { language: "eng", title: "SDH", text: "[door creaks] Hello" };

describe.skipIf(!hasTools())("EmbeddedSubtitles", () => {
  let folder: string;
  let into: string;
  const clip = (...tracks: Track[]) => withSubtitles(join(folder, "movie.mkv"), tracks);
  const embedded = (paths = {}) => new EmbeddedSubtitles(new VideoTools(paths));

  beforeEach(() => {
    folder = scratch();
    into = join(folder, "out");
    mkdirSync(into);
  });

  it("writes each text track to a file named for its language, captions and repeats marked", async () => {
    const written = await embedded().extract(clip(ENGLISH, SDH, { ...ENGLISH, text: "Hi" }, { text: "Hey" }), into);

    expect(written.map((path) => basename(path))).toEqual(["eng.srt", "SDH.eng.srt", "2_eng.srt", "Subtitles.srt"]);
    expect(written.map((path) => readFileSync(path, "utf8").split("\n")[2])).toEqual([
      "Hello",
      "[door creaks] Hello",
      "Hi",
      "Hey",
    ]);
  });

  it("names the files as the server reads them", async () => {
    const names = await embedded().names(clip(ENGLISH, SDH));

    expect(names.map((name) => subtitleName(`${name}.srt`, null))).toMatchObject([
      { language: "en", kind: "subtitles" },
      { language: "en", kind: "captions" },
    ]);
  });

  it("names the tracks without writing anything", async () => {
    expect(await embedded().names(clip(ENGLISH, SDH))).toEqual(["eng", "SDH.eng"]);
    expect(readdirSync(into)).toEqual([]);
  });

  it("leaves out image subtitles, which can't become text", async () => {
    const streams = [{ index: 2, codec_type: "subtitle", codec_name: "hdmv_pgs_subtitle", tags: { language: "eng" } }];
    const ffprobe = tool(folder, "ffprobe", `echo '${JSON.stringify({ streams, format: {} })}'`);

    expect(await embedded({ ffprobe }).names("movie.mkv")).toEqual([]);
  });

  it("names ffmpeg's reason when it can't write them out", async () => {
    const ffmpeg = tool(folder, "ffmpeg", "echo 'Error opening output eng.srt: Permission denied' >&2; exit 1");

    await expect(embedded({ ffmpeg }).extract(clip(ENGLISH), into)).rejects.toThrow(
      "could not read the subtitles inside movie.mkv: Error opening output eng.srt: Permission denied",
    );
  });
});
