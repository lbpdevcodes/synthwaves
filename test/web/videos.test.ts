import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import {
  addSubtitle,
  attach,
  createFolder,
  createUser,
  createVideo,
  resetLibrary,
  savePosition,
  tagGenre,
} from "../support/library";
import { createVisitor, open, read, send, signedIn } from "../support/web";
import { readLink } from "../support/links";

let listener: number;

beforeEach(async () => {
  await resetLibrary();
  listener = await createVisitor();
});

const movie = (title: string, extra: Record<string, unknown> = {}) =>
  createVideo(listener, title, { video_type: "movie", duration: 6000, ...extra });
const episode = (folder: number, season: number, number: number, extra: Record<string, unknown> = {}) =>
  createVideo(listener, `S${season}E${number}`, {
    video_type: "tv",
    folder_id: folder,
    season_number: season,
    episode_number: number,
    duration: 1320,
    ...extra,
  });

interface Entry {
  id: number;
  title: string;
  position: number;
  finished: boolean;
}
interface Listed extends Entry {
  added_at: string;
  genres: string[];
}
interface Videos {
  continuing: Entry[];
  folders: {
    id: number;
    name: string;
    kind: string;
    videos_count: number;
    cover_id: number | null;
    genres: string[];
    finished_count: number;
  }[];
  movies: Listed[];
}
const videos = () => read<Videos>("/web/videos");
const titles = (entries: Entry[]) => entries.map(({ title }) => title);

describe("GET /web/videos", () => {
  it("lists the ready movies, A to Z, those in a collection too", async () => {
    await movie("dune");
    await movie("Batman", { folder_id: await createFolder(listener, "Batman") });
    await movie("Converting", { status: "processing" });
    await createVideo(await createUser("someone@example.com", "x"), "Theirs", { video_type: "movie" });

    expect(titles((await videos()).movies)).toEqual(["Batman", "dune"]);
  });

  it("tells shows from collections of movies, and leaves out empty folders", async () => {
    const show = await createFolder(listener, "South Park");
    await episode(show, 1, 1);
    await episode(show, 1, 2);
    const collection = await createFolder(listener, "Batman");
    await movie("Batman", { folder_id: collection });
    await createFolder(listener, "Empty");

    expect((await videos()).folders).toEqual([
      {
        id: collection,
        name: "Batman",
        kind: "collection",
        videos_count: 1,
        cover_id: null,
        genres: [],
        finished_count: 0,
      },
      { id: show, name: "South Park", kind: "show", videos_count: 2, cover_id: null, genres: [], finished_count: 0 },
    ]);
  });

  it("gives a folder its own cover, or else its first video's picture", async () => {
    const show = await createFolder(listener, "South Park");
    const second = await episode(show, 1, 2);
    const first = await episode(show, 1, 1);
    for (const [index, video] of [second, first].entries())
      await attach("Video", video, "thumbnail", { key: `t${index}`, filename: "t.jpg", content_type: "image/jpeg" });
    const newest = () => env.DB.prepare(`SELECT max(id) AS id FROM active_storage_blobs`).first<number>("id");
    expect((await videos()).folders[0]!.cover_id).toBe(await newest());

    await attach("Folder", show, "cover_image", { key: "own", filename: "c.jpg", content_type: "image/jpeg" });
    expect((await videos()).folders[0]!.cover_id).toBe(await newest());
  });

  it("offers to continue what was left part way, and nothing barely started or finished", async () => {
    await savePosition(listener, await movie("half way"), 3000);
    await savePosition(listener, await movie("barely started"), 20);
    await savePosition(listener, await movie("finished"), 5900);

    expect(titles((await videos()).continuing)).toEqual(["half way"]);
  });
});

describe("what GET /web/videos says to filter and sort by", () => {
  it("gives a movie its genres, A to Z, and when it was added", async () => {
    const dune = await movie("Dune", { created_at: "2026-03-01 10:00:00.000000" });
    await tagGenre(listener, dune, "science fiction");
    await tagGenre(listener, dune, "adventure");
    await movie("Plain");

    const [first, second] = (await videos()).movies;
    expect(first).toMatchObject({ added_at: "2026-03-01 10:00:00.000000", genres: ["adventure", "science fiction"] });
    expect(second!.genres).toEqual([]);
  });

  it("gives a folder every genre in it once, and how many of its videos were finished", async () => {
    const show = await createFolder(listener, "South Park");
    const [first, second] = [await episode(show, 1, 1), await episode(show, 1, 2)];
    for (const one of [first, second]) await tagGenre(listener, one, "comedy");
    await tagGenre(listener, second, "animation");
    await savePosition(listener, first, 1319);
    await savePosition(listener, second, 600);

    expect((await videos()).folders[0]).toMatchObject({ genres: ["animation", "comedy"], finished_count: 1 });
  });
});

describe("GET /web/shows/:id", () => {
  it("answers the episodes by season and number, each with how far it was watched", async () => {
    const show = await createFolder(listener, "South Park");
    await episode(show, 2, 1);
    await savePosition(listener, await episode(show, 1, 2), 600);
    await savePosition(listener, await episode(show, 1, 1), 1310);

    const { name, videos } = await read<{ name: string; videos: Entry[] }>(`/web/shows/${show}`);

    expect(name).toBe("South Park");
    expect(videos.map(({ title, position, finished }) => [title, position, finished])).toEqual([
      ["S1E1", 0, true],
      ["S1E2", 600, false],
      ["S2E1", 0, false],
    ]);
  });

  it("answers 404 for someone else's", async () => {
    const theirs = await createFolder(await createUser("someone@example.com", "x"), "Theirs");

    expect((await open(`/web/shows/${theirs}`, await signedIn())).status).toBe(404);
  });
});

describe("GET /web/videos/:id", () => {
  it("answers what the player needs: where to start, the subtitles and the next episode", async () => {
    const show = await createFolder(listener, "South Park");
    const first = await episode(show, 1, 13);
    const next = await episode(show, 2, 1);
    await episode(show, 2, 2);
    await savePosition(listener, first, 600);
    const subtitles = await addSubtitle(first, "English", { language: "en" });

    expect(await read(`/web/videos/${first}`)).toMatchObject({
      id: first,
      title: "S1E13",
      position: 600,
      folder: { id: show, name: "South Park" },
      subtitles: [{ id: subtitles, label: "English", language: "en" }],
      next: { id: next, title: "S2E1" },
    });
  });

  it("has nothing next after the last episode, or for a movie", async () => {
    const show = await createFolder(listener, "South Park");
    const last = await episode(show, 1, 1);
    const collection = await createFolder(listener, "Batman");
    const batman = await movie("Batman", { folder_id: collection });
    await movie("Batman Returns", { folder_id: collection });

    expect(await read(`/web/videos/${last}`)).toMatchObject({ next: null });
    expect(await read(`/web/videos/${batman}`)).toMatchObject({ next: null });
  });

  it("answers 404 for a video still converting, or someone else's", async () => {
    const converting = await movie("Converting", { status: "processing" });
    const theirs = await createVideo(await createUser("someone@example.com", "x"), "Theirs");
    const cookie = await signedIn();

    for (const id of [converting, theirs]) expect((await open(`/web/videos/${id}`, cookie)).status).toBe(404);
  });
});

describe("GET /web/videos/:id/file", () => {
  it("redirects to the file, signed for six hours, so seeking works to a film's end", async () => {
    const dune = await movie("Dune");
    await attach("Video", dune, "file", { key: "dune-key", filename: "dune.mp4", content_type: "video/mp4" });

    const response = await open(`/web/videos/${dune}/file`, await signedIn());

    expect(response.status).toBe(302);
    expect(readLink(response.headers.get("location")!)).toMatchObject({ key: "dune-key", lasts: 21600 });
  });

  it("answers 404 for someone else's file", async () => {
    const theirs = await createVideo(await createUser("someone@example.com", "x"), "Theirs");
    await attach("Video", theirs, "file", { key: "k", filename: "t.mp4", content_type: "video/mp4" });

    expect((await open(`/web/videos/${theirs}/file`, await signedIn())).status).toBe(404);
  });
});

describe("GET /web/videos/:id/subtitles/:subtitle", () => {
  it("answers the WebVTT of the visitor's own video only", async () => {
    const dune = await movie("Dune");
    const subtitles = await addSubtitle(dune, "English", { vtt: "WEBVTT\n\nhello" });
    const theirs = await createVideo(await createUser("someone@example.com", "x"), "Theirs");
    const theirSubtitles = await addSubtitle(theirs, "English");
    const cookie = await signedIn();

    const response = await open(`/web/videos/${dune}/subtitles/${subtitles}`, cookie);

    expect(response.headers.get("content-type")).toBe("text/vtt; charset=utf-8");
    expect(await response.text()).toBe("WEBVTT\n\nhello");
    expect((await open(`/web/videos/${theirs}/subtitles/${theirSubtitles}`, cookie)).status).toBe(404);
  });
});

describe("PUT /web/videos/:id/position", () => {
  const save = (id: number, position: unknown) => send("PUT", `/web/videos/${id}/position`, { position });

  it("keeps where the video is, once a video", async () => {
    const dune = await movie("Dune");

    expect((await save(dune, 100)).status).toBe(204);
    expect((await save(dune, 250.5)).status).toBe(204);

    expect((await env.DB.prepare(`SELECT video_id, position FROM video_playback_positions`).all()).results).toEqual([
      { video_id: dune, position: 250.5 },
    ]);
  });

  it("refuses a position that isn't one, and someone else's video", async () => {
    const dune = await movie("Dune");
    const theirs = await createVideo(await createUser("someone@example.com", "x"), "Theirs");

    for (const position of [-1, "abc", null]) expect((await save(dune, position)).status).toBe(400);
    expect((await save(theirs, 10)).status).toBe(404);
    expect(await env.DB.prepare(`SELECT count(*) AS n FROM video_playback_positions`).first("n")).toBe(0);
  });
});
