import { beforeEach, describe, expect, it } from "vitest";
import { createTag, resetLibrary } from "../support/library";
import { getJson } from "../support/rest";
import { createListener } from "../support/subsonic";

beforeEach(async () => {
  await resetLibrary();
  await createListener();
});

const names = (body: { tags: { name: string }[] }) => body.tags.map((tag) => tag.name);

describe("GET /api/v1/tags", () => {
  it("lists every tag by name, unpaged", async () => {
    const rock = await createTag("rock");
    await createTag("ambient");

    const { status, body } = await getJson("/api/v1/tags");

    expect(status).toBe(200);
    expect(Object.keys(body)).toEqual(["tags"]);
    expect(names(body)).toEqual(["ambient", "rock"]);
    expect(JSON.stringify(body.tags[1])).toBe(JSON.stringify({ id: rock, name: "rock", tag_type: "genre" }));
  });

  it("filters by type and by how the name starts", async () => {
    await createTag("rock");
    await createTag("roadtrip", "mood");
    await createTag("hard rock");

    expect(names((await getJson("/api/v1/tags?type=mood")).body)).toEqual(["roadtrip"]);
    expect(names((await getJson("/api/v1/tags?q=ro")).body)).toEqual(["roadtrip", "rock"]);
    expect(names((await getJson("/api/v1/tags?q=ro&type=genre")).body)).toEqual(["rock"]);
  });
});
