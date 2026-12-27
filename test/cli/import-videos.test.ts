import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, onTestFinished } from "vitest";
import { hasTools, make, withSubtitles } from "./support/clips.ts";
import { FakeSynthwaves } from "./support/fake-synthwaves.ts";
import { place, scratch } from "./support/files.ts";
import { run, start } from "./support/run.ts";

const script = "bin/import_videos";
const FILED = "POST /api/import/videos";
const LOG = "synthwaves-uploaded.log";
const SHREK = "Shrek.2001.1080p.BluRay.x264.YIFY.mp4";
const SRT = "1\n00:00:00,000 --> 00:00:00,900\nOgres are like onions\n";

let folder: string;
beforeEach(() => void (folder = scratch()));

const movie = (relative: string) => make(join(folder, relative), ["-c:v", "libx264", "-ac", "2"]);
const linesOf = (text: string) => text.split("\n").filter((line) => line !== "");

describe("bin/import_videos", () => {
  it("prints its usage and fails when no folder is given", async () => {
    const { err, code } = await run(script, []);

    expect(err).toContain("Usage: bin/import_videos FOLDER");
    expect(code).toBe(1);
  });

  it("names a type it doesn't know", async () => {
    const { err, code } = await run(script, [folder, "--type", "cartoon"]);

    expect(err).toBe("import_videos: invalid argument: --type cartoon\n");
    expect(code).toBe(1);
  });

  it("names a folder that doesn't exist", async () => {
    const { err, code } = await run(script, [join(folder, "nope")]);

    expect(err).toBe(`import_videos: no such folder: ${join(folder, "nope")}\n`);
    expect(code).toBe(1);
  });

  it("names the missing credentials for a real run", async () => {
    const { err, code } = await run(script, [folder], { env: {} });

    expect(err).toContain("import_videos: set SYNTHWAVES_CLIENT_ID and SYNTHWAVES_SECRET_KEY");
    expect(code).toBe(1);
  });

  it("names a line in the titles file it can't read", async () => {
    place(folder, "synthwaves-titles.txt", "# fixes\nTheres Something\n");

    const { err, code } = await run(script, [folder, "--dry-run"]);

    expect(err).toBe(
      'import_videos: synthwaves-titles.txt line 2 has no "=" between the two titles: Theres Something\n',
    );
    expect(code).toBe(1);
  });
});

describe.skipIf(!hasTools())("bin/import_videos --dry-run", () => {
  const plan = async () => linesOf((await run(script, [folder, "--dry-run"], { env: {} })).out);
  const wouldUploadShrek = `Would upload "Shrek" (${SHREK}) with no subtitles`;

  it("lists what it would upload and what it skips, with the reason, and uploads nothing", async () => {
    withSubtitles(join(folder, "Dazed[TGx]/Dazed.and.Confused.1993.1080p.mkv"), [
      { language: "eng", title: "English", text: "Hello" },
      { language: "eng", title: "SDH", text: "[door creaks] Hello" },
    ]);
    movie(`Shrek (2001) [1080p]/${SHREK}`);
    place(folder, "Shrek (2001) [1080p]/Shrek.2001.1080p.BluRay.x264.YIFY.srt", SRT);
    place(folder, "Anchorman.2004.1080p.mp4.part");
    movie("Kung Fu Hustle 2004 1080p x264.mkv");
    movie("Theres.Something.About.Mary.EXTENDED.CUT.1998.1080p.mp4");
    movie("the.wire.s01e02.mp4");
    place(folder, LOG, "Kung Fu Hustle\tvideo 1319\t2026-11-11 21:40:00\n");
    place(folder, "synthwaves-titles.txt", "\nTheres Something About Mary = There's = Something About Mary\n");

    expect(await plan()).toEqual([
      'Skipping "Anchorman" (Anchorman.2004.1080p.mp4): still downloading',
      'Would upload "Dazed and Confused" (Dazed.and.Confused.1993.1080p.mkv) with 2 subtitle tracks from inside the file',
      'Skipping "Kung Fu Hustle" (Kung Fu Hustle 2004 1080p x264.mkv): uploaded already as video 1319',
      `Would upload "Shrek" (${SHREK}) with 1 subtitle file`,
      'Would upload "The Wire S01e02" (the.wire.s01e02.mp4) as season 1, episode 2, with no subtitles',
      'Would upload "There\'s = Something About Mary" (Theres.Something.About.Mary.EXTENDED.CUT.1998.1080p.mp4) with no subtitles',
    ]);
    expect(linesOf(readFileSync(join(folder, LOG), "utf8"))).toHaveLength(1);
  });

  it("skips a video another program is still writing", async () => {
    const writing = openSync(movie(SHREK), "a");
    onTestFinished(() => closeSync(writing));

    expect(await plan()).toEqual([`Skipping "Shrek" (${SHREK}): still being written`]);
  });

  it("leaves out hidden files, and links to folders", async () => {
    movie(SHREK);
    place(folder, `._${SHREK}`);
    symlinkSync(folder, join(folder, "again"));

    expect(await plan()).toEqual([wouldUploadShrek]);
  });

  it("names a folder it has no permission to read, and carries on", async () => {
    movie(SHREK);
    const locked = join(folder, "Locked");
    mkdirSync(locked);
    chmodSync(locked, 0o000);
    onTestFinished(() => chmodSync(locked, 0o755));

    expect(await plan()).toEqual([
      `Skipping the folder ${locked}: it can't be read (Permission denied)`,
      wouldUploadShrek,
    ]);
  });
});

describe.skipIf(!hasTools())("bin/import_videos against a server", () => {
  let server: FakeSynthwaves;
  beforeEach(async () => void (server = await FakeSynthwaves.start()));

  const send = (...args: string[]) => run(script, [folder, "--host", server.url, ...args]);

  it("uploads each video with its subtitles, logs it, and skips it on the next run", async () => {
    movie(SHREK);
    place(folder, "Shrek.2001.1080p.BluRay.x264.YIFY.srt", SRT);

    const first = await send();
    const again = await send();

    expect(first.out).toContain(`\n=== "Shrek" (${SHREK})\n`);
    expect(linesOf(first.out).slice(-3)).toEqual(['Uploaded 1: "Shrek" (video 7)', "Skipped 0", "Failed 0"]);
    expect(first.code).toBe(0);
    expect(server.json(FILED)).toMatchObject([{ title: "Shrek" }]);
    expect(server.to(`${FILED}/7/subtitles`)).toHaveLength(1);
    expect(readFileSync(join(folder, LOG), "utf8")).toMatch(
      /^Shrek\tvideo 7\t\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\tShrek\.2001\.1080p\.BluRay\.x264\.YIFY\.mp4\t\d+\thttp:\/\/127.0.0.1:\d+\n$/,
    );
    expect(again.out).toContain(`Skipping "Shrek" (${SHREK}): uploaded already as video 7`);
  });

  it("sends the text tracks inside a video that has no subtitle files beside it", async () => {
    withSubtitles(join(folder, "Half.Baked.1998.mkv"), [{ language: "eng", text: "Hello" }]);

    await send();

    expect(server.json(`${FILED}/7/subtitles`)).toMatchObject([{ filename: "eng.srt" }]);
  });

  it("files every video with the options given, and an episode's season and number", async () => {
    movie("law.and.order.svu.s01.e02.mp4");
    movie(SHREK);

    await send("--type", "tv", "--genre", "comedy", "--genre", "family", "--animated");

    const given = { video_type: "tv", genres: ["comedy", "family"], animated: true };
    const filed = server.json(FILED);
    expect(filed).toMatchObject([
      { ...given, season_number: 1, episode_number: 2 },
      { ...given, title: "Shrek" },
    ]);
    expect(filed[1]).not.toHaveProperty("season_number");
  });

  it("uploads a release and skips the sample clip that takes its title", async () => {
    movie("Sword/Sword.of.the.Stranger.2007-Sample.mp4");
    movie("Sword/Sword.of.the.Stranger.2007.mp4");

    const { out } = await send();

    expect(server.json("POST /api/import/direct_uploads")[0]!.filename).toBe("Sword.of.the.Stranger.2007.mp4");
    expect(server.to(FILED)).toHaveLength(1);
    expect(out).toContain('"Sword of the Stranger 2007-Sample" (Sword.of.the.Stranger.2007-Sample.mp4): a sample clip');
  });

  it("uploads every episode of a series whose titles stop at its year, and none of them again", async () => {
    for (const episode of ["S01E01", "S01E02", "S02E01"]) movie(`Fargo.2014.${episode}.mp4`);

    const first = await send();
    const again = await send();

    expect(server.json(FILED).map((sent) => [sent.title, sent.season_number, sent.episode_number])).toEqual([
      ["Fargo", 1, 1],
      ["Fargo", 1, 2],
      ["Fargo", 2, 1],
    ]);
    expect(first.out).toContain("Skipped 0\n");
    expect(again.out).toContain("Uploaded 0\nSkipped 3:");
  });

  it("knows an episode it uploaded under another file name", async () => {
    movie("Fargo.2014.S01E01.720p.mp4");
    await send();
    renameSync(join(folder, "Fargo.2014.S01E01.720p.mp4"), join(folder, "Fargo.2014.1x01.mp4"));

    await send();

    expect(server.to(FILED)).toHaveLength(1);
  });

  it("skips an episode an older log line may mean, and says how to upload it", async () => {
    movie("Fargo.2014.S01E02.mp4");
    place(folder, LOG, "Fargo\tvideo 1319\t2026-11-11 21:40:00\n");

    const { out } = await send();

    expect(server.to(FILED)).toEqual([]);
    expect(out).toContain(
      'Skipping "Fargo" (Fargo.2014.S01E02.mp4): video 1319 has this title, and the log doesn\'t say which episode it is; ' +
        "if it isn't this one, upload this file with bin/import_video --season 1 --episode 2\n",
    );
  });

  it("trusts an older log line whose title names the episode", async () => {
    movie("The.Wire.S01E02.mp4");
    place(folder, LOG, "The Wire S01E02\tvideo 1319\t2026-11-11 21:40:00\n");

    expect((await send()).out).toContain("(The.Wire.S01E02.mp4): uploaded already as video 1319\n");
  });

  it("finds an episode's own line past an older one with its title", async () => {
    movie("Fargo.2014.S01E02.mp4");
    const own = `Fargo\tvideo 1320\t2026-12-27 10:00:00\tFargo.2014.S01E02.mp4\t1\t${server.url}\n`;
    place(folder, LOG, `${own}Fargo\tvideo 1319\t2026-11-11 21:40:00\n`);

    expect((await send()).out).toContain("(Fargo.2014.S01E02.mp4): uploaded already as video 1320\n");
  });

  it("carries on after a video fails, logs nothing for it, and exits 1", async () => {
    place(folder, "Dazed.and.Confused.1993.mkv", "not a video");
    movie(SHREK);

    const { out, code } = await send();

    const reason = `could not read ${join(folder, "Dazed.and.Confused.1993.mkv")} as a video: `;
    expect(out).toContain(`Failed: ${reason}`);
    expect(linesOf(out).at(-1)).toContain(`Failed 1: "Dazed and Confused" (${reason}`);
    expect(readFileSync(join(folder, LOG), "utf8")).toMatch(/^Shrek\tvideo 7\t.*\n$/);
    expect(code).toBe(1);
  });

  it("keeps a video in the log when its subtitles are refused, and flags it", async () => {
    movie("Heat.notes.mp4");
    place(folder, "Heat.notes.srt", "not subtitles");

    const { out, code } = await send();

    expect(out).toContain('Check: "Heat Notes" is up as video 7, but Heat.notes.srt: subtitle rejected (422)');
    expect(out).toContain("; add it on the video's edit page\n");
    expect(readFileSync(join(folder, LOG), "utf8")).toContain("Heat Notes\tvideo 7\t");
    expect(code).toBe(1);
  });

  it("stops at Ctrl-C, without going on to the next video or logging the one it was on", async () => {
    movie("Aladdin.1992.mp4");
    movie(SHREK);
    server.on("PUT /storage", "stall");
    const { child, finished } = start(script, [folder, "--host", server.url]);
    await expect.poll(() => server.to("PUT /storage").length, { timeout: 10_000 }).toBe(1);

    child.kill("SIGINT");

    const { err, code } = await finished;
    expect([err, code]).toEqual(["import_videos: interrupted\n", 130]);
    expect(server.to("POST /api/import/direct_uploads")).toHaveLength(1);
    expect(existsSync(join(folder, LOG))).toBe(false);
  });
});
