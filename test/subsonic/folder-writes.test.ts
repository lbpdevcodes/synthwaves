import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { attach, createFolder, createUser, createVideo, favorite, resetLibrary } from "../support/library";
import { createListener, subsonicJson } from "../support/subsonic";

let listener: number;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
});

const all = async <Row = Record<string, unknown>>(sql: string) => (await env.DB.prepare(sql).all<Row>()).results;
const failed = (code: number, message: string) => ({ status: "failed", error: { code, message } });
const folders = () => all(`SELECT name, description, parent_id FROM folders ORDER BY id`);
const videoFolders = () => all(`SELECT title, folder_id FROM videos ORDER BY id`);

describe("createFolder", () => {
  it("makes a top-level folder and answers it", async () => {
    const answer = await subsonicJson("createFolder", { name: "Heat", description: "Mann" });

    const [made] = await all<{ id: number }>(`SELECT id FROM folders`);
    expect(await folders()).toEqual([{ name: "Heat", description: "Mann", parent_id: null }]);
    expect(answer.folder).toMatchObject({ id: String(made!.id), name: "Heat", description: "Mann", videoCount: 0 });
  });

  it("asks for a name", async () => {
    expect(await subsonicJson("createFolder", { name: " " })).toMatchObject(
      failed(10, "Required parameter is missing: name"),
    );
    expect(await folders()).toEqual([]);
  });

  it("makes it inside parentId's folder", async () => {
    const parent = await createFolder(listener, "TV");

    const answer = await subsonicJson("createFolder", { name: "Season 1", parentId: String(parent) });

    expect(answer.folder).toMatchObject({ name: "Season 1", parentId: String(parent) });
  });

  it("refuses a parent the user doesn't have", async () => {
    const theirs = await createFolder(await createUser("other@example.com", "pw"), "Theirs");

    expect(await subsonicJson("createFolder", { name: "Mine", parentId: String(theirs) })).toMatchObject(
      failed(70, "Folder not found"),
    );
    expect(await all(`SELECT name FROM folders WHERE name = 'Mine'`)).toEqual([]);
  });

  it("files every repeated videoId, and answers the ready ones", async () => {
    const pilot = await createVideo(listener, "Pilot");
    const pending = await createVideo(listener, "Pending", { status: "processing" });

    const answer = await subsonicJson("createFolder", [
      ["name", "Show"],
      ["videoId", String(pilot)],
      ["videoId", String(pending)],
    ]);

    const [made] = await all<{ id: number }>(`SELECT id FROM folders`);
    expect(await videoFolders()).toEqual([
      { title: "Pilot", folder_id: made!.id },
      { title: "Pending", folder_id: made!.id },
    ]);
    expect((answer.folder as { video: unknown[] }).video).toHaveLength(1);
  });

  it("files every videoId[]", async () => {
    const pilot = await createVideo(listener, "Pilot");
    const second = await createVideo(listener, "Second");

    await subsonicJson("createFolder", [
      ["name", "Show"],
      ["videoId[]", String(pilot)],
      ["videoId[]", String(second)],
    ]);

    const [made] = await all<{ id: number }>(`SELECT id FROM folders`);
    expect(await videoFolders()).toEqual([
      { title: "Pilot", folder_id: made!.id },
      { title: "Second", folder_id: made!.id },
    ]);
  });

  it("makes no folder when a video isn't the user's", async () => {
    const pilot = await createVideo(listener, "Pilot");

    const answer = await subsonicJson("createFolder", [
      ["name", "Show"],
      ["videoId", String(pilot)],
      ["videoId", "999999"],
    ]);

    expect(answer).toMatchObject(failed(70, "Video not found"));
    expect(await folders()).toEqual([]);
    expect(await videoFolders()).toEqual([{ title: "Pilot", folder_id: null }]);
  });

  it("refuses a name its level already has, but not another level's", async () => {
    const tv = await createFolder(listener, "TV");
    await createFolder(listener, "Season 1", { parent_id: tv });

    expect(await subsonicJson("createFolder", { name: "Season 1", parentId: String(tv) })).toMatchObject(
      failed(0, "Name has already been taken"),
    );
    expect((await subsonicJson("createFolder", { name: "Season 1" })).status).toBe("ok");
  });
});

describe("updateFolder", () => {
  let folder: number;

  beforeEach(async () => {
    folder = await createFolder(listener, "Heat", { description: "Mann" });
  });

  it("asks for an id", async () => {
    expect(await subsonicJson("updateFolder", { name: "x" })).toMatchObject(
      failed(10, "Required parameter is missing: id"),
    );
  });

  it("refuses a folder the user doesn't have", async () => {
    expect(await subsonicJson("updateFolder", { id: "999999", name: "x" })).toMatchObject(
      failed(70, "Folder not found"),
    );
  });

  it("changes only what it is sent", async () => {
    const answer = await subsonicJson("updateFolder", { id: String(folder), name: "Heat (1995)" });

    expect(await folders()).toEqual([{ name: "Heat (1995)", description: "Mann", parent_id: null }]);
    expect(answer.folder).toMatchObject({ id: String(folder), name: "Heat (1995)" });
  });

  it("moves it into parentId's folder, and back out with an empty parentId", async () => {
    const movies = await createFolder(listener, "Movies");

    await subsonicJson("updateFolder", { id: String(folder), parentId: String(movies) });
    expect(await all(`SELECT parent_id FROM folders WHERE id = ${folder}`)).toEqual([{ parent_id: movies }]);

    await subsonicJson("updateFolder", { id: String(folder), parentId: "" });
    expect(await all(`SELECT parent_id FROM folders WHERE id = ${folder}`)).toEqual([{ parent_id: null }]);
  });

  it("refuses to move it inside itself or anything inside it", async () => {
    const inner = await createFolder(listener, "Inner", { parent_id: folder });

    expect(await subsonicJson("updateFolder", { id: String(folder), parentId: String(inner) })).toMatchObject(
      failed(0, "Heat can't go inside itself or anything inside it"),
    );
  });

  it("refuses a blank name", async () => {
    expect(await subsonicJson("updateFolder", { id: String(folder), name: "" })).toMatchObject(
      failed(0, "Name can't be blank"),
    );
  });

  it("adds and removes videos, leaving another folder's video alone", async () => {
    const other = await createFolder(listener, "Other");
    const adding = await createVideo(listener, "Adding");
    const leaving = await createVideo(listener, "Leaving", { folder_id: folder });
    const elsewhere = await createVideo(listener, "Elsewhere", { folder_id: other });

    await subsonicJson("updateFolder", [
      ["id", String(folder)],
      ["videoIdToAdd", String(adding)],
      ["videoIdToRemove", String(leaving)],
      ["videoIdToRemove", String(elsewhere)],
    ]);

    expect(await videoFolders()).toEqual([
      { title: "Adding", folder_id: folder },
      { title: "Leaving", folder_id: null },
      { title: "Elsewhere", folder_id: other },
    ]);
  });

  it("changes nothing when a video to add isn't the user's", async () => {
    const answer = await subsonicJson("updateFolder", [
      ["id", String(folder)],
      ["name", "Renamed"],
      ["videoIdToAdd", "999999"],
    ]);

    expect(answer).toMatchObject(failed(70, "Video not found"));
    expect(await folders()).toEqual([{ name: "Heat", description: "Mann", parent_id: null }]);
  });
});

describe("deleteFolder", () => {
  it("asks for an id, and refuses a folder the user doesn't have", async () => {
    expect(await subsonicJson("deleteFolder")).toMatchObject(failed(10, "Required parameter is missing: id"));
    expect(await subsonicJson("deleteFolder", { id: "999999" })).toMatchObject(failed(70, "Folder not found"));
  });

  it("moves what it holds up one level", async () => {
    const tv = await createFolder(listener, "TV");
    const show = await createFolder(listener, "Show", { parent_id: tv });
    const season = await createFolder(listener, "Season 1", { parent_id: show });
    await createVideo(listener, "Pilot", { folder_id: show });

    const answer = await subsonicJson("deleteFolder", { id: String(show) });

    expect(answer.status).toBe("ok");
    expect(await all(`SELECT id, parent_id FROM folders ORDER BY id`)).toEqual([
      { id: tv, parent_id: null },
      { id: season, parent_id: tv },
    ]);
    expect(await videoFolders()).toEqual([{ title: "Pilot", folder_id: tv }]);
  });

  it("leaves a top-level folder's videos loose", async () => {
    const show = await createFolder(listener, "Show");
    await createVideo(listener, "Pilot", { folder_id: show });

    await subsonicJson("deleteFolder", { id: String(show) });

    expect(await videoFolders()).toEqual([{ title: "Pilot", folder_id: null }]);
  });

  it("refuses when a folder inside would meet one of the same name", async () => {
    const tv = await createFolder(listener, "TV");
    const show = await createFolder(listener, "Show", { parent_id: tv });
    await createFolder(listener, "Extras", { parent_id: show });
    await createFolder(listener, "Extras", { parent_id: tv });
    const loose = await createFolder(listener, "Loose");
    await createFolder(listener, "TV", { parent_id: loose });

    expect(await subsonicJson("deleteFolder", { id: String(show) })).toMatchObject(
      failed(0, "Can't delete Show: TV already has one named Extras."),
    );
    expect(await subsonicJson("deleteFolder", { id: String(loose) })).toMatchObject(
      failed(0, "Can't delete Loose: Videos already has one named TV."),
    );
    expect(await all(`SELECT count(*) AS n FROM folders`)).toEqual([{ n: 6 }]);
  });

  it("takes its favorites and its cover's attachment with it", async () => {
    const show = await createFolder(listener, "Show");
    await favorite(listener, "Folder", show, "2026-01-01 00:00:00.000000");
    await attach("Folder", show, "cover_image", { key: "cover-key", filename: "cover.jpg" });

    await subsonicJson("deleteFolder", { id: String(show) });

    expect(await all(`SELECT id FROM favorites`)).toEqual([]);
    expect(await all(`SELECT id FROM active_storage_attachments`)).toEqual([]);
  });
});
