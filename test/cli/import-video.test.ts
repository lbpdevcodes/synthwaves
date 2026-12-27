import { chmodSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, onTestFinished } from "vitest";
import { clips, hasTools } from "./support/clips.ts";
import { FakeSynthwaves } from "./support/fake-synthwaves.ts";
import { place, scratch } from "./support/files.ts";
import { run, start } from "./support/run.ts";

const script = "bin/import_video";
const DEAD_HOST = "http://127.0.0.1:9";
const FILED = "POST /api/import/videos";

let folder: string;
let movie: string;

beforeEach(() => {
  folder = scratch();
  movie = place(folder, "Heat.mkv", "not a video");
});

describe("bin/import_video", () => {
  it("prints its usage and fails when no file is given", async () => {
    const { err, code } = await run(script, []);

    expect(err).toContain("Usage: bin/import_video PATH");
    expect(code).toBe(1);
  });

  it("prints its usage when asked", async () => {
    const { out, code } = await run(script, ["--help"]);

    expect(out).toContain("Usage: bin/import_video PATH");
    expect(code).toBe(0);
  });

  it("names the missing credentials", async () => {
    const { err, code } = await run(script, ["Heat.mkv"], { env: {} });

    expect(err).toContain("import_video: set SYNTHWAVES_CLIENT_ID and SYNTHWAVES_SECRET_KEY");
    expect(code).toBe(1);
  });

  it("names a file that doesn't exist", async () => {
    const { err, code } = await run(script, [join(folder, "Nope.mkv")]);

    expect(err).toBe(`import_video: no such file: ${join(folder, "Nope.mkv")}\n`);
    expect(code).toBe(1);
  });

  it.each([
    ["--type", "cartoon"],
    ["--season", "one"],
    ["--year", "19x5"],
  ])("names a value it can't take (%s %s)", async (option, value) => {
    const { err, code } = await run(script, [movie, option, value]);

    expect(err).toBe(`import_video: invalid argument: ${option} ${value}\n`);
    expect(code).toBe(1);
  });

  it("names an option it doesn't have", async () => {
    const { err, code } = await run(script, [movie, "--colour"]);

    expect(err).toMatch(/^import_video: .*--colour/);
    expect(code).toBe(1);
  });

  it.skipIf(!hasTools())("checks the file with ffprobe before uploading anything", async () => {
    const { err, code } = await run(script, [movie, "--host", DEAD_HOST]);

    expect(err).toContain(`import_video: could not read ${movie} as a video`);
    expect(code).toBe(1);
  });

  it("uploads it untouched with --no-encode", async () => {
    const { err, code } = await run(script, [movie, "--no-encode", "--host", DEAD_HOST]);

    expect(err).toContain("import_video: connection to 127.0.0.1 failed");
    expect(code).toBe(1);
  });

  it("finds a relative path from the folder it is run in", async () => {
    const server = await FakeSynthwaves.start();

    const { code } = await run(script, ["Heat.mkv", "--no-encode", "--host", server.url], { cwd: folder });

    expect(server.to("PUT /storage")[0]!.body.toString()).toBe("not a video");
    expect(code).toBe(0);
  });

  describe("subtitles", () => {
    const subtitlesFor = async (...args: string[]) => (await run(script, [movie, "--no-encode", ...args])).out;

    beforeEach(() => {
      place(folder, "Subs/English.srt", "english");
      place(folder, "Subs/Canadian.fre.srt", "french");
    });

    it("names those it will send before it uploads anything", async () => {
      expect(await subtitlesFor()).toBe("Subtitles: Canadian.fre.srt, English.srt\n");
    });

    it("sends none with --no-subtitles", async () => {
      expect(await subtitlesFor("--no-subtitles")).toBe("Subtitles: none\n");
    });

    it("sends only the files named with --subtitle", async () => {
      const chosen = place(folder, "Heat.commentary.srt", "commentary");

      expect(await subtitlesFor("--subtitle", chosen)).toBe("Subtitles: Heat.commentary.srt\n");
    });

    it("names a --subtitle file that doesn't exist before uploading anything", async () => {
      const missing = join(folder, "Heat.nope.srt");

      const { err, code } = await run(script, [movie, "--subtitle", missing, "--no-encode"]);

      expect(err).toBe(`import_video: no such subtitle file: ${missing}\n`);
      expect(code).toBe(1);
    });
  });

  describe("against a server", () => {
    let server: FakeSynthwaves;
    beforeEach(async () => void (server = await FakeSynthwaves.start()));

    const send = (path: string, ...args: string[]) => run(script, [path, "--host", server.url, ...args]);

    it.skipIf(!hasTools())("files a video the server would keep with its details and thumbnail", async () => {
      const clip = clips.h264(folder);

      const { out, err, code } = await send(clip);

      expect(out).toContain(`Filed "Heat" as video 7 (ready).\nIt is ready to watch: ${server.url}/videos/7\n`);
      const [video, thumbnail] = server.to("PUT /storage").map((put) => put.body);
      expect(video!.equals(readFileSync(clip))).toBe(true);
      expect([...thumbnail!.subarray(0, 2)]).toEqual([0xff, 0xd8]);
      expect(server.json("POST /api/import/direct_uploads").map((sent) => sent.content_type)).toEqual([
        "video/mp4",
        "image/jpeg",
      ]);
      expect(server.json(FILED)[0]).toMatchObject({
        signed_blob_id: "blob",
        thumbnail_signed_blob_id: "blob",
        details: { video_codec: "h264", audio_codec: "aac", audio_channels: 2, width: 320, height: 240 },
      });
      expect([err, code]).toEqual(["", 0]);
    });

    it.skipIf(!hasTools())("uploads the copy it converted, with the subtitles beside the original", async () => {
      const clip = clips.mpeg4Surround(folder);
      place(folder, "clip.en.srt", "english");

      const { out, code } = await send(clip);

      expect(out).toMatch(/^Subtitles: clip.en.srt\n\rEncoding clip.mkv:/);
      expect(server.json("POST /api/import/direct_uploads")[0]).toMatchObject({ filename: "clip.mp4" });
      expect(code).toBe(0);
    });

    it("files the video with everything it is given", async () => {
      const fields = ["--title", "Pilot", "--folder", "Heat: The Series", "--season", "1", "--episode", "2"];
      const kind = ["--type", "tv", "--year", "1999", "--genre", "comedy", "--genre", "crime", "--animated"];

      await send(movie, "--no-encode", ...fields, ...kind);

      expect(server.json(FILED)).toEqual([
        {
          signed_blob_id: "blob",
          title: "Pilot",
          folder_name: "Heat: The Series",
          season_number: 1,
          episode_number: 2,
          video_type: "tv",
          year: 1999,
          genres: ["comedy", "crime"],
          animated: true,
        },
      ]);
    });

    it("leaves to the server what it isn't given", async () => {
      await send(movie, "--no-encode");

      expect(server.json(FILED)).toEqual([{ signed_blob_id: "blob" }]);
    });

    it("sends each subtitle file once the video is filed, as its bytes are", async () => {
      place(folder, "Subs/English.srt", "english");
      place(folder, "Subs/Canadian.fre.srt", Buffer.from("D\xe9j\xe0 vu", "latin1"));

      const { out, err, code } = await send(movie, "--no-encode");

      expect(server.requests.map((request) => request.call).slice(-3)).toEqual([
        FILED,
        `${FILED}/7/subtitles`,
        `${FILED}/7/subtitles`,
      ]);
      expect(server.json(`${FILED}/7/subtitles`)).toEqual([
        { filename: "Canadian.fre.srt", content_base64: Buffer.from("D\xe9j\xe0 vu", "latin1").toString("base64") },
        { filename: "English.srt", content_base64: Buffer.from("english").toString("base64") },
      ]);
      expect(out).toContain(
        `It appears under Watch → Videos once the server has processed it: ${server.url}/videos/7\n` +
          "Added subtitles: Canadian.fre\nAdded subtitles: English\n",
      );
      expect([err, code]).toEqual(["", 0]);
    });

    it("sends the rest when the server refuses one, says where to add it, and fails", async () => {
      place(folder, "Subs/a-notes.srt", "not subtitles");
      place(folder, "Subs/English.srt", "english");

      const { out, err, code } = await send(movie, "--no-encode");

      expect(out).toContain("Added subtitles: English\n");
      expect(err).toBe(
        "import_video: could not add a-notes.srt: subtitle rejected (422): a-notes.srt: no subtitle cues found\n" +
          `import_video: video 7 is uploaded; add the missing subtitles at ${server.url}/videos/7/edit\n`,
      );
      expect(code).toBe(1);
    });

    it("names the server's reason when it refuses to file the video", async () => {
      server.on(FILED, { status: 422, json: { error: "Invalid signed blob ID" } });

      const { err, code } = await send(movie, "--no-encode");

      expect(err).toBe("import_video: video import rejected (422): Invalid signed blob ID\n");
      expect(code).toBe(1);
    });

    describe("run again", () => {
      const LOG = "synthwaves-uploaded.log";
      const again = (...args: string[]) => send(movie, "--no-encode", ...args);
      const filed = () => server.to(FILED).length;

      it("skips a video it has uploaded, and says how to send it anyway", async () => {
        await again();

        const { out, err, code } = await again();

        expect(server.to("PUT /storage")).toHaveLength(1);
        expect(filed()).toBe(1);
        expect(out).toBe("Skipping Heat.mkv: uploaded already as video 7. Pass --again to upload it again.\n");
        expect([err, code]).toEqual(["", 0]);
      });

      it("uploads it again with --again", async () => {
        await again();
        await again("--again");

        expect(filed()).toBe(2);
      });

      it("uploads another file that has taken its name", async () => {
        await again();
        place(folder, "Heat.mkv", "the extended cut");
        await again();

        expect(filed()).toBe(2);
      });

      it("uploads to another server what it sent to this one", async () => {
        await again();
        const other = await FakeSynthwaves.start();

        await run(script, [movie, "--no-encode", "--host", other.url]);

        expect(other.to(FILED)).toHaveLength(1);
      });

      it("tries again a video the server refused", async () => {
        server.on(
          FILED,
          { status: 422, json: { error: "no" } },
          { status: 201, json: { id: 8, title: "Heat", status: "processing" } },
        );

        expect((await again()).code).toBe(1);
        expect((await again()).code).toBe(0);
        expect(filed()).toBe(2);
      });

      it("remembers a video whose subtitles were refused, so it is never sent twice", async () => {
        place(folder, "Heat.notes.srt", "not subtitles");

        expect((await again()).code).toBe(1);
        await again();

        expect(filed()).toBe(1);
      });

      it.skipIf(!hasTools())("shares its log with import_videos, both ways", async () => {
        const clip = clips.h264(folder);
        rmSync(movie);
        await send(clip);
        const all = await run("bin/import_videos", [folder, "--host", server.url]);
        expect(all.out).toContain('Skipping "Clip" (clip.mp4): uploaded already as video 7');

        rmSync(join(folder, LOG));
        await run("bin/import_videos", [folder, "--host", server.url]);
        expect((await send(clip)).out).toContain("Skipping clip.mp4: uploaded already as video 7.");
        expect(filed()).toBe(2);
      });

      it.skipIf(!hasTools())("doesn't stop import_videos sending a video to another server", async () => {
        const clip = clips.h264(folder);
        rmSync(movie);
        await send(clip);
        const other = await FakeSynthwaves.start();

        await run("bin/import_videos", [folder, "--host", other.url]);

        expect(other.to(FILED)).toHaveLength(1);
      });

      it("still files the video from a folder it can't write to, and says it won't remember it", async () => {
        chmodSync(folder, 0o555);
        onTestFinished(() => chmodSync(folder, 0o755));

        const { out, code } = await again();

        expect(filed()).toBe(1);
        expect(out).toContain("Could not write synthwaves-uploaded.log (");
        expect(code).toBe(0);
      });
    });

    it.skipIf(!hasTools())("stops on Ctrl-C with exit 130, leaving no temporary copy", async () => {
      const temporary = scratch();
      server.on("PUT /storage", "stall");
      const env = { SYNTHWAVES_CLIENT_ID: "id", SYNTHWAVES_SECRET_KEY: "key", TMPDIR: temporary };
      const { child, finished } = start(script, [clips.mpeg4Surround(folder), "--host", server.url], { env });
      await expect.poll(() => server.to("PUT /storage").length, { timeout: 10_000 }).toBe(1);

      child.kill("SIGINT");

      const { err, code } = await finished;
      expect(err).toBe("import_video: interrupted\n");
      expect(code).toBe(130);
      expect(readdirSync(temporary)).toEqual([]);
    });
  });
});
