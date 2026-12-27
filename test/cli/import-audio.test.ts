import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { FakeSynthwaves } from "./support/fake-synthwaves.ts";
import { scratch, tool } from "./support/files.ts";
import { run } from "./support/run.ts";

const script = "bin/import_audio";
const PLAYLIST = "https://www.youtube.com/playlist?list=PL1";
const IMPORT = "POST /api/v1/youtube_imports";
const KEY = { SYNTHWAVES_CLIENT_ID: "bc_id", SYNTHWAVES_SECRET_KEY: "secret" };

// Stands in for yt-dlp: writes "audio of <id>" where -o says, notes its arguments, and fails for "gone".
const YT_DLP = `
[ "$1" = "--version" ] && exit 0
echo "$@" >> "$(dirname "$0")/calls"
while [ $# -gt 1 ]; do [ "$1" = "-o" ] && output="$2"; shift; done
id="\${1##*v=}"
if [ "$id" = "gone" ]; then echo "ERROR: [youtube] gone: Video unavailable" >&2; echo "bye" >&2; exit 1; fi
printf "audio of $id" > "$(dirname "$output")/$id.mp3"`;

let server: FakeSynthwaves;
let folder: string;
let temporary: string;

const track = (id: number, video: string) => ({ id, title: `Song ${id}`, youtube_video_id: video });

beforeEach(async () => {
  server = await FakeSynthwaves.start();
  folder = scratch();
  temporary = scratch();
  tool(folder, "yt-dlp", YT_DLP);
  const missing_audio = [track(1, "aaa"), track(2, "bbb")];
  server
    .on(IMPORT, { status: 201, json: { title: "Mix", track_count: 3, tracks_missing_audio: 2, missing_audio } })
    .on("POST /api/v1/tracks/1/audio", { json: { has_audio: true } })
    .on("POST /api/v1/tracks/2/audio", { json: { has_audio: true } });
});

const go = (...args: string[]) =>
  run(script, ["--host", server.url, ...args], {
    env: { ...KEY, PATH: `${folder}:/usr/bin:/bin`, TMPDIR: temporary },
  });

describe("bin/import_audio", () => {
  it("asks for a playlist or an album", async () => {
    const { err, code } = await go();

    expect(err).toBe("import_audio: pass a playlist URL or --album ID\n");
    expect(code).toBe(1);
  });

  it("names the missing credentials", async () => {
    const { err, code } = await run(script, [PLAYLIST], { env: {} });

    expect(err).toContain("import_audio: set SYNTHWAVES_CLIENT_ID and SYNTHWAVES_SECRET_KEY");
    expect(code).toBe(1);
  });

  it("says when yt-dlp is missing, before calling the server", async () => {
    const { err, code } = await run(script, [PLAYLIST, "--host", server.url], {
      env: { ...KEY, PATH: "/usr/bin:/bin" },
    });

    expect(err).toBe("import_audio: yt-dlp is not installed (brew install yt-dlp)\n");
    expect([code, server.requests]).toEqual([1, []]);
  });

  it("imports a playlist and pushes the audio of each track missing it", async () => {
    const { out, err, code } = await go(PLAYLIST);

    expect(server.json(IMPORT)).toEqual([{ url: PLAYLIST, category: "music" }]);
    expect(out).toBe(
      'Imported "Mix" — 3 tracks, 2 missing audio\nPushing audio for 2 tracks...\n' +
        "  Song 1... ok\n  Song 2... ok\nDone: 2 pushed, 0 failed\n",
    );
    expect([err, code]).toEqual(["", 0]);
  });

  it("sends the MP3 as the audio_file of a form, and deletes its own copy", async () => {
    await go(PLAYLIST);

    const [sent] = server.to("POST /api/v1/tracks/2/audio");
    const form = await new Response(new Uint8Array(sent!.body), {
      headers: { "content-type": sent!.headers["content-type"]! },
    }).formData();
    const file = form.get("audio_file") as File;
    expect([file.name, await file.text()]).toEqual(["bbb.mp3", "audio of bbb"]);
    expect(readdirSync(temporary)).toEqual([]);
  });

  it("asks yt-dlp for its best MP3 of the one video", async () => {
    await go(PLAYLIST, "--limit", "1");

    expect(readFileSync(join(folder, "calls"), "utf8")).toMatch(
      /^-x --audio-format mp3 --audio-quality 0 --no-playlist -o \S+ https:\/\/www.youtube.com\/watch\?v=aaa\n$/,
    );
  });

  it("sends the category and playlist given", async () => {
    await go(PLAYLIST, "--category", "podcast", "--playlist", "9");
    await go(PLAYLIST, "--new-playlist", "Night Drive");

    expect(server.json(IMPORT)).toEqual([
      { url: PLAYLIST, category: "podcast", playlist_id: 9 },
      { url: PLAYLIST, category: "music", new_playlist_name: "Night Drive" },
    ]);
  });

  it("takes the API key from its options over the environment", async () => {
    await go(PLAYLIST, "--client-id", "other", "--secret-key", "own");

    expect(server.json("POST /api/v1/auth/token")[0]).toEqual({ client_id: "other", secret_key: "own" });
  });

  it("pushes only an album's tracks that came from YouTube and have no audio", async () => {
    const tracks = [
      { ...track(1, "aaa"), has_audio: false },
      { ...track(2, "bbb"), has_audio: true },
      { id: 3, title: "Song 3", youtube_video_id: null, has_audio: false },
    ];
    server.on("GET /api/v1/albums/42", { json: { tracks } });

    const { out } = await go("--album", "42");

    expect(out).toBe("Pushing audio for 1 track...\n  Song 1... ok\nDone: 1 pushed, 0 failed\n");
    expect(server.to(IMPORT)).toEqual([]);
  });

  it("does nothing when every track has audio", async () => {
    server.on("GET /api/v1/albums/42", { json: { tracks: [] } });

    const { out, code } = await go("--album", "42");

    expect([out, code]).toEqual(["Nothing to do — all tracks have audio.\n", 0]);
  });

  it("carries on after a download or a push fails, names both, and exits 1", async () => {
    const missing_audio = [track(4, "gone"), track(5, "eee"), track(1, "aaa")];
    server
      .on(IMPORT, { status: 201, json: { title: "Mix", track_count: 3, tracks_missing_audio: 3, missing_audio } })
      .on("POST /api/v1/tracks/5/audio", { status: 422, json: { error: "Not audio" } });

    const { out, code } = await go(PLAYLIST);

    expect(out).toContain(
      "  Song 4... DOWNLOAD FAILED (ERROR: [youtube] gone: Video unavailable)\n" +
        "  Song 5... PUSH FAILED (audio rejected (422): Not audio)\n" +
        "  Song 1... ok\nDone: 1 pushed, 2 failed\nFailed tracks: Song 4, Song 5\n",
    );
    expect(code).toBe(1);
  });

  it("names the server's reason when it refuses the import", async () => {
    server.on(IMPORT, { status: 422, json: { error: "Not a playlist" } });

    const { err, code } = await go(PLAYLIST);

    expect([err, code]).toEqual(["import_audio: import failed (422): Not a playlist\n", 1]);
  });
});
