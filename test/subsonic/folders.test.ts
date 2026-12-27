import { beforeEach, describe, expect, it } from "vitest";
import { createFolder, createVideo, resetLibrary } from "../support/library";
import { createListener, subsonicJson } from "../support/subsonic";

let listener: number;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
});

describe("Subsonic getFolders", () => {
  it("lists every folder by name, nested ones too, with its ready videos counted", async () => {
    const southPark = await createFolder(listener, "South Park", { created_at: "2026-03-10 02:58:31.250000" });
    const season = await createFolder(listener, "Season 1", { parent_id: southPark, description: "The first one" });
    const batman = await createFolder(listener, "Batman", { description: "  " });
    await createVideo(listener, "Cartman Gets an Anal Probe", { folder_id: season });
    await createVideo(listener, "Weight Gain 4000", { folder_id: season });
    await createVideo(listener, "Converting", { folder_id: season, status: "processing" });

    const body = await subsonicJson("getFolders");

    const folders = (body.folders as { folder: Record<string, unknown>[] }).folder;
    expect(folders.map((folder) => folder.name)).toEqual(["Batman", "Season 1", "South Park"]);
    expect(folders[0]).toEqual({ id: String(batman), name: "Batman", videoCount: 0, created: "2026-12-01T10:00:00Z" });
    expect(folders[1]).toMatchObject({ description: "The first one", parentId: String(southPark), videoCount: 2 });
    expect(folders[2]).toMatchObject({ videoCount: 0, created: "2026-03-10T02:58:31Z" });
  });
});

describe("Subsonic getFolder", () => {
  it("answers the folder with its ready videos by season, then episode", async () => {
    const southPark = await createFolder(listener, "South Park");
    await createVideo(listener, "S2E1", { folder_id: southPark, season_number: 2, episode_number: 1 });
    await createVideo(listener, "S1E2", { folder_id: southPark, season_number: 1, episode_number: 2 });
    await createVideo(listener, "S1E1", { folder_id: southPark, season_number: 1, episode_number: 1 });
    await createVideo(listener, "Converting", { folder_id: southPark, status: "processing" });

    const body = await subsonicJson("getFolder", { id: String(southPark) });

    const folder = body.folder as { videoCount: number; video: { title: string; folderName: string }[] };
    expect(folder).toMatchObject({ id: String(southPark), name: "South Park", videoCount: 3 });
    expect(folder.video.map((video) => video.title)).toEqual(["S1E1", "S1E2", "S2E1"]);
    expect(folder.video[0]!.folderName).toBe("South Park");
  });

  it("answers error 70 for an unknown folder", async () => {
    for (const id of ["999999", "abc"])
      expect((await subsonicJson("getFolder", { id })).error).toEqual({ code: 70, message: "Folder not found" });
  });
});
