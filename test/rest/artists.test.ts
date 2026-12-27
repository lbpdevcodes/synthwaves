import { beforeEach, describe, expect, it } from "vitest";
import { attach, createAlbum, createArtist, createTrack, createUser, resetLibrary } from "../support/library";
import { bearer, getJson, listenerToken, rest } from "../support/rest";
import { createListener } from "../support/subsonic";

let listener: number;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
});

const added = (day: number) => ({ created_at: `2026-11-${String(day).padStart(2, "0")} 10:00:00.123456` });

const names = (body: { artists: { name: string }[] }) => body.artists.map((artist) => artist.name);

describe("GET /api/v1/artists", () => {
  it("lists the user's artists newest first, each with its counts, and the page it is", async () => {
    const burial = await createArtist(listener, "Burial", "music", {
      image_url: "https://img/burial.jpg",
      ...added(2),
    });
    await createArtist(listener, "Kode9", "music", added(3));
    const stranger = await createUser("stranger@example.com", "secret");
    await createArtist(stranger, "Not Mine", "music", added(9));
    const untrue = await createAlbum(listener, burial, "Untrue");
    await createAlbum(listener, burial, "Burial");
    await createTrack(listener, untrue, burial, "Archangel");

    const { status, type, body } = await getJson("/api/v1/artists");

    expect([status, type]).toEqual([200, "application/json; charset=utf-8"]);
    expect(names(body)).toEqual(["Kode9", "Burial"]);
    expect(JSON.stringify(body.artists[1])).toBe(
      JSON.stringify({
        id: burial,
        albums_count: 2,
        category: "music",
        created_at: "2026-11-02T10:00:00.123Z",
        image_url: "https://img/burial.jpg",
        name: "Burial",
        tracks_count: 1,
      }),
    );
    expect(body.pagination).toEqual({ page: 1, per_page: 24, total_pages: 1, total_count: 2 });
  });

  it("pages by per_page, at most 100, reading page and per_page as Ruby's to_i does", async () => {
    for (let day = 1; day <= 5; day++) await createArtist(listener, `Artist ${day}`, "music", added(day));

    const second = (await getJson("/api/v1/artists?per_page=2&page=2.7")).body;
    const tooFar = (await getJson("/api/v1/artists?per_page=2&page=9")).body;
    const belowOne = (await getJson("/api/v1/artists?page=0")).body;
    const junk = (await getJson("/api/v1/artists?page=abc&per_page=500")).body;

    expect([names(second), second.pagination]).toEqual([
      ["Artist 3", "Artist 2"],
      { page: 2, per_page: 2, total_pages: 3, total_count: 5 },
    ]);
    expect([names(tooFar), tooFar.pagination.page]).toEqual([[], 9]);
    expect(belowOne.pagination.page).toBe(1);
    expect(junk.pagination).toEqual({ page: 1, per_page: 100, total_pages: 1, total_count: 5 });
  });

  it("answers 500 for a per_page below one, as Pagy refuses it", async () => {
    const token = await listenerToken();

    for (const perPage of ["0", "-5", "abc"])
      expect((await rest(`/api/v1/artists?per_page=${perPage}`, bearer(token))).status).toBe(500);
  });

  it("filters by a piece of the name and by category", async () => {
    await createArtist(listener, "Burial", "music", added(1));
    await createArtist(listener, "Buried Alive", "podcast", added(2));
    await createArtist(listener, "Kode9", "music", added(3));

    expect(names((await getJson("/api/v1/artists?q=BURI")).body)).toEqual(["Buried Alive", "Burial"]);
    expect(names((await getJson("/api/v1/artists?q=buri&category=music")).body)).toEqual(["Burial"]);
    expect(names((await getJson("/api/v1/artists?category=bogus")).body)).toEqual([]);
  });

  it("sorts by any column in either direction, else newest first", async () => {
    await createArtist(listener, "Burial", "music", added(1));
    await createArtist(listener, "Aphex Twin", "music", added(2));
    await createArtist(listener, "Kode9", "podcast", added(3));

    expect(names((await getJson("/api/v1/artists?sort=name&direction=asc")).body)).toEqual([
      "Aphex Twin",
      "Burial",
      "Kode9",
    ]);
    expect(names((await getJson("/api/v1/artists?sort=category")).body)[0]).toBe("Kode9");
    expect(names((await getJson("/api/v1/artists?sort=bogus&direction=sideways")).body)).toEqual([
      "Kode9",
      "Aphex Twin",
      "Burial",
    ]);
  });
});

describe("GET /api/v1/artists/:id", () => {
  it("answers the artist with its albums, newest year first, then by title, each with a cover URL", async () => {
    const burial = await createArtist(listener, "Burial", "music", added(1));
    const untrue = await createAlbum(listener, burial, "Untrue", { year: 2007, genre: "Dubstep" });
    const rival = await createAlbum(listener, burial, "Rival Dealer", { year: 2013 });
    const antidawn = await createAlbum(listener, burial, "Antidawn", { year: 2013 });
    await createTrack(listener, untrue, burial, "Archangel");
    await attach("Album", untrue, "cover_image", {
      key: "cover-key",
      filename: "Untrue cover.jpg",
      content_type: "image/jpeg",
    });

    const { status, body } = await getJson(`/api/v1/artists/${burial}`);

    expect(status).toBe(200);
    expect(Object.keys(body)).toEqual([
      "id",
      "albums_count",
      "category",
      "created_at",
      "image_url",
      "name",
      "tracks_count",
      "albums",
    ]);
    expect(body.albums.map((album: { id: number }) => album.id)).toEqual([antidawn, rival, untrue]);
    const cover = body.albums[2].cover_image_url as string;
    expect(JSON.stringify({ ...body.albums[2], cover_image_url: "<url>" })).toBe(
      JSON.stringify({
        id: untrue,
        cover_image_url: "<url>",
        genre: "Dubstep",
        title: "Untrue",
        tracks_count: 1,
        year: 2007,
      }),
    );
    expect(cover).toMatch(
      /^https:\/\/example\.com\/rails\/active_storage\/blobs\/redirect\/[^/]+\/Untrue%20cover\.jpg$/,
    );
    expect(body.albums[0].cover_image_url).toBeNull();
  });

  it("answers 404 for another user's artist, an unknown id or one that isn't a number", async () => {
    const stranger = await createUser("stranger@example.com", "secret");
    const theirs = await createArtist(stranger, "Not Mine");

    for (const id of [String(theirs), "999999", "abc"])
      expect(await getJson(`/api/v1/artists/${id}`)).toEqual({
        status: 404,
        type: "application/json; charset=utf-8",
        body: { error: "Not found" },
      });
  });

  it("reads the id's leading number, as find casts it", async () => {
    const burial = await createArtist(listener, "Burial");

    expect((await getJson(`/api/v1/artists/${burial}abc`)).body.name).toBe("Burial");
  });
});
