import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { createAlbum, createArtist, createTrack, createUser, resetLibrary, tag } from "../support/library";
import { sendJson } from "../support/rest";
import { createListener } from "../support/subsonic";

let listener: number;
let burial: number;
let untrue: number;
let archangel: number;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
  burial = await createArtist(listener, "Burial");
  untrue = await createAlbum(listener, burial, "Untrue");
  archangel = await createTrack(listener, untrue, burial, "Archangel");
});

const tags = async () => (await env.DB.prepare("SELECT id, name, tag_type FROM tags ORDER BY id").all()).results;
const taggings = async () =>
  (await env.DB.prepare("SELECT id, tag_id, taggable_type, taggable_id, user_id FROM taggings ORDER BY id").all())
    .results;

const tagTrack = (body: Record<string, unknown>) =>
  sendJson("POST", "/api/v1/taggings", { taggable_type: "Track", taggable_id: archangel, ...body });

describe("POST /api/v1/taggings", () => {
  it("tags the user's track with a new tag, its name stripped and downcased", async () => {
    const { status, body } = await tagTrack({ name: "\t Dark ΣΑΣ\n", tag_type: "genre" });

    const [made] = (await tags()) as { id: number }[];
    expect(status).toBe(201);
    expect(JSON.stringify(body)).toBe(
      JSON.stringify({
        id: body.id,
        tag: { id: made!.id, name: "dark σασ", tag_type: "genre" },
        taggable_type: "Track",
        taggable_id: archangel,
      }),
    );
    expect(await taggings()).toEqual([
      { id: body.id, tag_id: made!.id, taggable_type: "Track", taggable_id: archangel, user_id: listener },
    ]);
  });

  it("reuses the tag and the tagging that exist, still answering 201", async () => {
    const existing = await tag(listener, { type: "Track", id: archangel }, "dubstep");

    const { status, body } = await tagTrack({ name: "DubStep", tag_type: "genre" });

    expect([status, body.id, (await tags()).length, (await taggings()).length]).toEqual([201, existing, 1, 1]);
  });

  it("tags the user's albums and artists", async () => {
    await sendJson("POST", "/api/v1/taggings", {
      name: "uk",
      tag_type: "mood",
      taggable_type: "Album",
      taggable_id: untrue,
    });
    await sendJson("POST", "/api/v1/taggings", {
      name: "uk",
      tag_type: "mood",
      taggable_type: "Artist",
      taggable_id: String(burial),
    });

    expect((await taggings()).map((row) => [row.taggable_type, row.taggable_id])).toEqual([
      ["Album", untrue],
      ["Artist", burial],
    ]);
  });

  it('reads the name as Ruby\'s to_s does: true is "true"', async () => {
    await tagTrack({ name: true, tag_type: "mood" });

    expect(await tags()).toMatchObject([{ name: "true", tag_type: "mood" }]);
  });

  it("refuses any other taggable_type with 422", async () => {
    for (const taggable_type of ["Video", "track", undefined])
      expect(await tagTrack({ name: "x", tag_type: "genre", taggable_type })).toEqual({
        status: 422,
        type: "application/json; charset=utf-8",
        body: { error: "taggable_type must be one of: Track, Album, Artist" },
      });
    expect(await tags()).toEqual([]);
  });

  it("answers 404 for another user's record or an unknown one, creating no tag", async () => {
    const stranger = await createUser("stranger@example.com", "secret");
    const theirs = await createArtist(stranger, "Someone");

    for (const body of [
      { taggable_type: "Artist", taggable_id: theirs },
      { taggable_type: "Track", taggable_id: 999999 },
      { taggable_type: "Track" },
    ])
      expect(await sendJson("POST", "/api/v1/taggings", { name: "x", tag_type: "genre", ...body })).toMatchObject({
        status: 404,
        body: { error: "Not found" },
      });
    expect(await tags()).toEqual([]);
  });

  it("refuses a tag Rails won't save with 422 and its messages, in order", async () => {
    const errors = [];
    for (const body of [{ name: "  ", tag_type: "genre" }, { name: "x", tag_type: "style" }, { name: "x" }, {}])
      errors.push((await tagTrack(body)).body.error);

    expect(errors).toEqual([
      "Validation failed: Name can't be blank",
      "Validation failed: Tag type is not included in the list",
      "Validation failed: Tag type can't be blank, Tag type is not included in the list",
      "Validation failed: Name can't be blank, Tag type can't be blank, Tag type is not included in the list",
    ]);
    expect([await tags(), await taggings()]).toEqual([[], []]);
  });
});

describe("DELETE /api/v1/taggings/:id", () => {
  it("removes the user's tagging and keeps the tag", async () => {
    const tagging = await tag(listener, { type: "Track", id: archangel }, "dubstep");

    const answer = await sendJson("DELETE", `/api/v1/taggings/${tagging}`);

    expect([answer.status, answer.body, await taggings(), (await tags()).length]).toEqual([204, null, [], 1]);
  });

  it("answers 404 for another user's tagging or an unknown one", async () => {
    const stranger = await createUser("stranger@example.com", "secret");
    const theirs = await tag(stranger, { type: "Track", id: archangel }, "dubstep");

    for (const id of [theirs, 999999])
      expect(await sendJson("DELETE", `/api/v1/taggings/${id}`)).toMatchObject({
        status: 404,
        body: { error: "Not found" },
      });
    expect((await taggings()).length).toBe(1);
  });
});
