import { beforeEach, describe, expect, it } from "vitest";
import {
  attach,
  attachAudio,
  createAlbum,
  createArtist,
  createTrack,
  createUser,
  resetLibrary,
} from "../support/library";
import { getJson } from "../support/rest";
import { createListener } from "../support/subsonic";

let listener: number;
let burial: number;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
  burial = await createArtist(listener, "Burial");
});

const added = (day: number) => ({ created_at: `2026-11-${String(day).padStart(2, "0")} 10:00:00.250000` });

const titles = (body: { albums: { title: string }[] }) => body.albums.map((album) => album.title);

describe("GET /api/v1/albums", () => {
  it("lists the user's albums newest first, each with its artist, cover and track count", async () => {
    const untrue = await createAlbum(listener, burial, "Untrue", { year: 2007, genre: "Dubstep", ...added(1) });
    await createAlbum(listener, burial, "Rival Dealer", added(2));
    await createTrack(listener, untrue, burial, "Archangel");
    await attach("Album", untrue, "cover_image", { key: "k", filename: "cover.jpg", content_type: "image/jpeg" });
    const stranger = await createUser("stranger@example.com", "secret");
    await createAlbum(stranger, await createArtist(stranger, "Someone"), "Not Mine", added(9));

    const { status, body } = await getJson("/api/v1/albums");

    expect(status).toBe(200);
    expect(titles(body)).toEqual(["Rival Dealer", "Untrue"]);
    const cover = body.albums[1].cover_image_url as string;
    expect(JSON.stringify({ ...body.albums[1], cover_image_url: "<url>" })).toBe(
      JSON.stringify({
        id: untrue,
        artist: { id: burial, name: "Burial" },
        cover_image_url: "<url>",
        created_at: "2026-11-01T10:00:00.250Z",
        genre: "Dubstep",
        title: "Untrue",
        tracks_count: 1,
        year: 2007,
      }),
    );
    expect(cover).toMatch(/\/rails\/active_storage\/blobs\/redirect\/[^/]+\/cover\.jpg$/);
    expect(body.pagination).toEqual({ page: 1, per_page: 24, total_pages: 1, total_count: 2 });
  });

  it("filters by a piece of the title and by artist, where an id that isn't a number matches nothing", async () => {
    const kode9 = await createArtist(listener, "Kode9");
    await createAlbum(listener, burial, "Untrue", added(1));
    await createAlbum(listener, kode9, "Memories of the Future", added(2));
    await createAlbum(listener, kode9, "Nothing", added(3));

    expect(titles((await getJson("/api/v1/albums?q=TRUE")).body)).toEqual(["Untrue"]);
    expect(titles((await getJson(`/api/v1/albums?artist_id=${kode9}`)).body)).toEqual([
      "Nothing",
      "Memories of the Future",
    ]);
    expect(titles((await getJson(`/api/v1/albums?artist_id=${kode9}abc&q=noth`)).body)).toEqual(["Nothing"]);
    expect(titles((await getJson("/api/v1/albums?artist_id=abc")).body)).toEqual([]);
  });

  it("sorts and pages as the artists index does", async () => {
    await createAlbum(listener, burial, "Untrue", { year: 2007, ...added(1) });
    await createAlbum(listener, burial, "Antidawn", { year: 2022, ...added(2) });
    await createAlbum(listener, burial, "Rival Dealer", { year: 2013, ...added(3) });

    const byYear = (await getJson("/api/v1/albums?sort=year&direction=asc&per_page=2&page=2")).body;

    expect([titles(byYear), byYear.pagination]).toEqual([
      ["Antidawn"],
      { page: 2, per_page: 2, total_pages: 2, total_count: 3 },
    ]);
  });
});

describe("GET /api/v1/albums/:id", () => {
  it("answers the album with its tracks by disc and number, and their total duration", async () => {
    const untrue = await createAlbum(listener, burial, "Untrue", { year: 2007 });
    const second = await createTrack(listener, untrue, burial, "Near Dark", {
      disc_number: 1,
      track_number: 2,
      duration: 237.25,
    });
    const bonus = await createTrack(listener, untrue, burial, "Bonus", {
      disc_number: 2,
      track_number: 1,
      duration: 100,
    });
    const first = await createTrack(listener, untrue, burial, "Archangel", {
      disc_number: 1,
      track_number: 1,
      duration: 238.5,
      file_format: "mp3",
      youtube_video_id: "abc123",
      download_status: "completed",
    });
    await attachAudio(first, "audio-key");

    const { status, body } = await getJson(`/api/v1/albums/${untrue}`);

    expect(status).toBe(200);
    expect(Object.keys(body)).toEqual([
      "id",
      "artist",
      "cover_image_url",
      "created_at",
      "genre",
      "title",
      "tracks_count",
      "year",
      "total_duration",
      "tracks",
    ]);
    expect(body.total_duration).toBe(575.75);
    expect(body.tracks.map((track: { id: number }) => track.id)).toEqual([first, second, bonus]);
    expect(JSON.stringify(body.tracks[0])).toBe(
      JSON.stringify({
        id: first,
        disc_number: 1,
        download_status: "completed",
        duration: 238.5,
        file_format: "mp3",
        has_audio: true,
        title: "Archangel",
        track_number: 1,
        youtube_video_id: "abc123",
      }),
    );
    expect(body.tracks[1].has_audio).toBe(false);
  });

  it("answers a total duration of 0 for an album with no tracks", async () => {
    const empty = await createAlbum(listener, burial, "Empty");

    expect((await getJson(`/api/v1/albums/${empty}`)).body).toMatchObject({ total_duration: 0, tracks: [] });
  });

  it("answers 404 for another user's album, an unknown id or one that isn't a number", async () => {
    const stranger = await createUser("stranger@example.com", "secret");
    const theirs = await createAlbum(stranger, await createArtist(stranger, "Someone"), "Not Mine");

    for (const id of [String(theirs), "999999", "abc"])
      expect(await getJson(`/api/v1/albums/${id}`)).toEqual({
        status: 404,
        type: "application/json; charset=utf-8",
        body: { error: "Not found" },
      });
  });
});
