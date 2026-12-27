import { beforeEach, describe, expect, it } from "vitest";
import {
  addSubtitle,
  createFolder,
  createUser,
  createVideo,
  resetLibrary,
  savePosition,
  tagGenre,
} from "../support/library";
import { createListener, subsonicJson, subsonicResponse, subsonicXml } from "../support/subsonic";

let listener: number;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
});

const videos = async (params: Record<string, string> = {}) =>
  ((await subsonicJson("getVideos", params)).videos as { video: Record<string, unknown>[] }).video;

describe("Subsonic getVideos", () => {
  it("lists the ready videos as entries, with the folder's name and the genres sorted", async () => {
    const batman = await createFolder(listener, "Batman");
    const halloween = await createVideo(listener, "The Long Halloween", {
      description: "",
      duration: 5130.7,
      width: 720,
      height: 406,
      file_size: 423788317,
      file_format: "mp4",
      folder_id: batman,
      video_type: "movie",
      year: 2021,
      created_at: "2026-11-12 01:16:07.500000",
    });
    await tagGenre(listener, halloween, "crime");
    await tagGenre(listener, halloween, "action");
    await createVideo(listener, "Still Converting", { status: "processing" });

    expect(await videos()).toEqual([
      {
        id: String(halloween),
        title: "The Long Halloween",
        description: "",
        duration: 5130,
        width: 720,
        height: 406,
        size: 423788317,
        contentType: "video/mp4",
        fileFormat: "mp4",
        folderId: String(batman),
        folderName: "Batman",
        videoType: "movie",
        year: 2021,
        genres: ["action", "crime"],
        created: "2026-11-12T01:16:07Z",
      },
    ]);
  });

  it("narrows to one folder, reading folderId as a WHERE does: a word matches nothing, a blank filters nothing", async () => {
    const batman = await createFolder(listener, "Batman");
    await createVideo(listener, "The Long Halloween", { folder_id: batman });
    await createVideo(listener, "Heat");

    const titles = async (folderId: string) => (await videos({ folderId })).map((video) => video.title);

    expect(await titles(String(batman))).toEqual(["The Long Halloween"]);
    expect(await titles(`${batman}abc`)).toEqual(["The Long Halloween"]);
    expect(await titles("abc")).toEqual([]);
    expect(await titles(" ")).toEqual(["The Long Halloween", "Heat"]);
  });

  it("narrows to titles containing the query", async () => {
    await createVideo(listener, "The Long Halloween");
    await createVideo(listener, "Heat");

    expect((await videos({ query: "LONG" })).map((video) => video.title)).toEqual(["The Long Halloween"]);
  });
});

describe("Subsonic getVideo", () => {
  it("answers any of the user's videos, whatever its status, with its subtitles by label", async () => {
    const video = await createVideo(listener, "Heat", { status: "processing" });
    const spanish = await addSubtitle(video, "Spanish", { language: "es", kind: "subtitles" });
    const english = await addSubtitle(video, "English (SDH)", { language: "en", kind: "captions" });

    const body = await subsonicJson("getVideo", { id: String(video) });

    expect(body.video).toMatchObject({ id: String(video), title: "Heat" });
    expect((body.video as { subtitles: unknown }).subtitles).toEqual([
      { id: String(english), label: "English (SDH)", language: "en", kind: "captions" },
      { id: String(spanish), label: "Spanish", language: "es", kind: "subtitles" },
    ]);
  });

  it("answers error 70 for another user's video or an unknown id", async () => {
    const theirs = await createVideo(await createUser("stranger@example.com", "secret"), "Theirs");

    for (const id of [String(theirs), "999999", "abc"])
      expect((await subsonicJson("getVideo", { id })).error).toEqual({ code: 70, message: "Video not found" });
  });
});

describe("Subsonic getVideoSubtitle", () => {
  it("serves one subtitle's WebVTT as text/vtt", async () => {
    const video = await createVideo(listener, "Heat");
    const english = await addSubtitle(video, "English", { vtt: "WEBVTT\n\n00:01.000 --> 00:02.000\nHello\n" });

    const response = await subsonicResponse("getVideoSubtitle", { videoId: String(video), id: String(english) });

    expect(response.headers.get("content-type")).toBe("text/vtt; charset=utf-8");
    expect(await response.text()).toBe("WEBVTT\n\n00:01.000 --> 00:02.000\nHello\n");
  });

  it("answers error 70 for a subtitle of another video, or of another user's video", async () => {
    const heat = await createVideo(listener, "Heat");
    const other = await createVideo(listener, "Ronin");
    const theirs = await createVideo(await createUser("stranger@example.com", "secret"), "Theirs");
    const theirSubtitle = await addSubtitle(theirs, "English");
    const roninSubtitle = await addSubtitle(other, "English");

    for (const [videoId, id] of [
      [heat, roninSubtitle],
      [theirs, theirSubtitle],
    ])
      expect((await subsonicJson("getVideoSubtitle", { videoId: String(videoId), id: String(id) })).error).toEqual({
        code: 70,
        message: "Subtitle not found",
      });
  });
});

describe("Subsonic getPlaybackPosition", () => {
  it("answers the saved position, written as Ruby writes a Float", async () => {
    const video = await createVideo(listener, "Heat");
    await savePosition(listener, video, 1289);

    expect(await subsonicXml("getPlaybackPosition", { id: String(video) })).toContain(
      `<playbackPosition id="${video}" position="1289.0"></playbackPosition>`,
    );
  });

  it("answers 0 when nothing is saved, and error 70 for an unknown video", async () => {
    const video = await createVideo(listener, "Heat");

    expect((await subsonicJson("getPlaybackPosition", { id: String(video) })).playbackPosition).toEqual({
      id: String(video),
      position: 0,
    });
    expect((await subsonicJson("getPlaybackPosition", { id: "999999" })).error).toEqual({
      code: 70,
      message: "Video not found",
    });
  });
});
