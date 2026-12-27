import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { hasTools, song } from "./support/clips.ts";
import { FakeSynthwaves, type Received } from "./support/fake-synthwaves.ts";
import { place, scratch } from "./support/files.ts";
import { run } from "./support/run.ts";

const script = "bin/import_music";
const TRACKS = "POST /api/import/tracks";

let folder: string;
beforeEach(() => void (folder = scratch()));

describe("bin/import_music", () => {
  it("prints its usage and fails when no folder is given", async () => {
    const { err, code } = await run(script, []);

    expect(err).toContain("Usage: bin/import_music FOLDER");
    expect(code).toBe(1);
  });

  it("names a folder that doesn't exist", async () => {
    const { err, code } = await run(script, [join(folder, "nope")]);

    expect([err, code]).toEqual([`import_music: no such folder: ${join(folder, "nope")}\n`, 1]);
  });

  it("names the missing credentials for a real run", async () => {
    const { err, code } = await run(script, [folder], { env: {} });

    expect(err).toContain("import_music: set SYNTHWAVES_CLIENT_ID and SYNTHWAVES_SECRET_KEY");
    expect(code).toBe(1);
  });

  it("lists every audio file on a dry run, in path order, and uploads nothing", async () => {
    for (const name of ["b/2.flac", "a/1.MP3", "a/cover.jpg", "a/._1.mp3", "c.opus"]) place(folder, name);

    const { out, code } = await run(script, [folder, "--dry-run", "--delete"], { env: {} });

    expect(out).toBe(
      "Would upload a/1.MP3\nWould upload b/2.flac\nWould upload c.opus\n3 of 3 audio files to upload.\n",
    );
    expect([code, existsSync(join(folder, "c.opus"))]).toEqual([0, true]);
  });

  it("leaves out the folders named with --exclude, and only those", async () => {
    for (const name of ["Music/1.mp3", "Musicals/2.mp3", "Old/3.mp3"]) place(folder, name);
    const exclude = ["--exclude", join(folder, "Music"), "--exclude", join(folder, "Old")];

    const { out } = await run(script, [folder, "--dry-run", ...exclude], { env: {} });

    expect(out).toBe("Would upload Musicals/2.mp3\n1 of 1 audio file to upload.\n");
  });

  it("leaves out the Music app's library unless it is the folder given", async () => {
    place(folder, "Music/Music/Media/1.mp3");
    place(folder, "Music/2.mp3");
    const env = { HOME: folder };

    const all = await run(script, [join(folder, "Music"), "--dry-run"], { env });
    const library = await run(script, [join(folder, "Music/Music"), "--dry-run"], { env });

    expect(all.out).toBe("Would upload 2.mp3\n1 of 1 audio file to upload.\n");
    expect(library.out).toBe("Would upload Media/1.mp3\n1 of 1 audio file to upload.\n");
  });
});

describe.skipIf(!hasTools())("bin/import_music against a server", () => {
  let server: FakeSynthwaves;
  const TAGS = { title: "Turbo Killer", artist: "Carpenter Brut", album: "Trilogy", date: "2015", track: "3/18" };
  const created = ({ body }: Received) => {
    const { title, artist } = JSON.parse(body.toString()) as Record<string, string>;
    return {
      status: 201,
      json: { id: 1, title: title ?? "untitled", artist: artist ?? "Unknown Artist", created: true },
    };
  };
  const send = (...args: string[]) => run(script, [folder, "--host", server.url, ...args]);

  beforeEach(async () => void (server = (await FakeSynthwaves.start()).on(TRACKS, created)));

  it("uploads a file and files it with its own tags", async () => {
    const path = song(join(folder, "Carpenter Brut/Turbo.mp3"), { ...TAGS, genre: "Synthwave", disc: "2" });

    const { out, err, code } = await send();

    expect(server.to("PUT /storage")[0]!.body.equals(readFileSync(path))).toBe(true);
    expect(server.json("POST /api/import/direct_uploads")).toMatchObject([
      { filename: "Turbo.mp3", content_type: "audio/mpeg" },
    ]);
    expect(server.json(TRACKS)).toMatchObject([
      {
        signed_blob_id: "blob",
        title: "Turbo Killer",
        artist: "Carpenter Brut",
        album: "Trilogy",
        year: 2015,
        genre: "Synthwave",
        track_number: 3,
        disc_number: 2,
        file_format: "mp3",
      },
    ]);
    expect(server.json(TRACKS)[0]!.duration).toBeCloseTo(1, 0);
    expect(out).toContain('[1/1] "Turbo Killer" by Carpenter Brut — created\n');
    expect(out).toContain("Done: 1 created, 0 already existed, 0 skipped, 0 failed\n");
    expect([err, code]).toEqual(["", 0]);
  });

  it("keeps the files on this computer unless told to delete them", async () => {
    const path = song(join(folder, "Turbo.mp3"), TAGS);

    const { code } = await send();

    expect([code, existsSync(path)]).toEqual([0, true]);
  });

  it("with --delete, deletes what the server has and the folders that leaves empty, never the one given", async () => {
    song(join(folder, "Brut/Trilogy/Turbo.mp3"), TAGS);
    song(join(folder, "Perturbator/Venger.mp3"), { ...TAGS, title: "Venger" });
    place(folder, "Perturbator/notes.txt", "keep");
    mkdirSync(join(folder, "Empty already"));

    const { out } = await send("--delete");

    expect(["Brut", "Perturbator/Venger.mp3"].map((name) => existsSync(join(folder, name)))).toEqual([false, false]);
    expect(["Perturbator/notes.txt", "Empty already"].map((name) => existsSync(join(folder, name)))).toEqual([
      true,
      true,
    ]);
    expect(out).toContain("Done: 2 created, 0 already existed, 0 skipped, 0 failed, 2 deleted from this computer\n");
  });

  it("keeps the folder given when --delete empties it", async () => {
    song(join(folder, "Turbo.mp3"), TAGS);

    await send("--delete");

    expect([existsSync(folder), existsSync(join(folder, "Turbo.mp3"))]).toEqual([true, false]);
  });

  it("says when the server has a track already", async () => {
    song(join(folder, "Turbo.mp3"), TAGS);
    server.on(TRACKS, { json: { id: 1, title: "Turbo Killer", artist: "Carpenter Brut", created: false } });

    const { out, code } = await send();

    expect(out).toContain('[1/1] "Turbo Killer" by Carpenter Brut — already there\n');
    expect(out).toContain("Done: 0 created, 1 already existed, 0 skipped, 0 failed\n");
    expect(code).toBe(0);
  });

  it("carries on after a file fails, never deletes it, and exits 1", async () => {
    const broken = place(folder, "a.mp3", "not a song");
    const refused = song(join(folder, "b.mp3"), { ...TAGS, title: "Refused" });
    song(join(folder, "c.mp3"), TAGS);
    server.on(TRACKS, { status: 422, json: { error: "Title is taken" } }, created);

    const { out, code } = await send("--delete");

    expect(out).toContain("[1/3] a.mp3 — FAILED (could not read its tags: no audio in it)\n");
    expect(out).toContain("[2/3] b.mp3 — FAILED (track import rejected (422): Title is taken)\n");
    expect(out).toContain("Done: 1 created, 0 already existed, 0 skipped, 2 failed, 1 deleted from this computer\n");
    expect([existsSync(broken), existsSync(refused), code]).toEqual([true, true, 1]);
  });

  describe("run again", () => {
    const LOG = "synthwaves-uploaded-music.log";
    const SHOWN = "GET /api/v1/tracks/1";
    let path: string;

    beforeEach(async () => {
      path = song(join(folder, "Turbo.mp3"), TAGS);
      await send();
    });

    it("sends nothing for a song it has uploaded", async () => {
      const { out, code } = await send();

      expect(server.to("POST /api/import/direct_uploads")).toHaveLength(1);
      expect(server.to(TRACKS)).toHaveLength(1);
      expect(out).toBe(
        "[1/1] Turbo.mp3 — skipped, uploaded already as track 1\n" +
          "Done: 0 created, 0 already existed, 1 skipped, 0 failed\n",
      );
      expect(code).toBe(0);
    });

    it("knows a song that has been renamed and moved", async () => {
      mkdirSync(join(folder, "Brut"));
      renameSync(path, join(folder, "Brut/01 Turbo Killer.mp3"));

      await send();

      expect(server.to(TRACKS)).toHaveLength(1);
    });

    it("uploads only the songs added since", async () => {
      song(join(folder, "Venger.mp3"), { ...TAGS, title: "Venger" });

      const { out } = await send();

      expect(server.json(TRACKS).map((sent) => sent.title)).toEqual(["Turbo Killer", "Venger"]);
      expect(out).toContain("Done: 1 created, 0 already existed, 1 skipped, 0 failed\n");
    });

    it("tries again a song that failed", async () => {
      song(join(folder, "Venger.mp3"), { ...TAGS, title: "Venger" });
      server.on(TRACKS, { status: 422, json: { error: "Title is taken" } }, created);

      expect((await send()).code).toBe(1);
      expect((await send()).out).toContain('"Venger" by Carpenter Brut — created\n');
    });

    it("says on a dry run what it would skip", async () => {
      const { out } = await send("--dry-run");

      expect(out).toBe("Skipping Turbo.mp3: uploaded already as track 1\n0 of 1 audio file to upload.\n");
    });

    it("uploads to another server what it sent to this one", async () => {
      const other = (await FakeSynthwaves.start()).on(TRACKS, created);

      await run(script, [folder, "--host", other.url]);

      expect(other.to(TRACKS)).toHaveLength(1);
    });

    it("with --delete, deletes an uploaded song once the server says it still has the audio", async () => {
      server.on(SHOWN, { json: { id: 1, has_audio: true } });

      const { out } = await send("--delete");

      expect(existsSync(path)).toBe(false);
      expect(server.to(TRACKS)).toHaveLength(1);
      expect(out).toContain("1 skipped, 0 failed, 1 deleted from this computer\n");
    });

    it.each([
      ["has lost the track", { status: 404, json: { error: "Not found" } }],
      ["has the track without its audio", { json: { id: 1, has_audio: false } }],
    ])("with --delete, uploads the song again when the server %s", async (_, shown) => {
      server.on(SHOWN, shown);

      const { out } = await send("--delete");

      expect(server.to(TRACKS)).toHaveLength(2);
      expect(out).toContain("Done: 1 created, 0 already existed, 0 skipped, 0 failed, 1 deleted");
    });

    it("with --delete, keeps the song when the server can't say", async () => {
      server.on(SHOWN, { status: 500, text: "" });

      const { code } = await send("--delete");

      expect([existsSync(path), server.to(TRACKS).length, code]).toEqual([true, 1, 1]);
    });

    it("remembers a song the server had already", async () => {
      rmSync(join(folder, LOG));
      server.on(TRACKS, { json: { id: 1, title: "Turbo Killer", artist: "Carpenter Brut", created: false } });

      await send();
      const { out } = await send();

      expect(out).toContain("uploaded already as track 1");
    });
  });

  it.each(["mp3", "flac", "ogg", "m4a", "aac", "wav", "wma", "opus", "webm"])("takes a .%s file", async (format) => {
    song(join(folder, `song.${format}`));

    const { code } = await send();

    expect(server.json(TRACKS)).toMatchObject([{ file_format: format }]);
    expect(code).toBe(0);
  });
});
