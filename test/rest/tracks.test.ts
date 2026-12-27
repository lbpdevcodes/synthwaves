import { beforeEach, describe, expect, it } from "vitest";
import {
  attach,
  attachAudio,
  createAlbum,
  createArtist,
  createTrack,
  createUser,
  indexTrack,
  resetLibrary,
  tag,
} from "../support/library";
import { getJson } from "../support/rest";
import { createListener } from "../support/subsonic";

let listener: number;
let burial: number;
let untrue: number;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
  burial = await createArtist(listener, "Burial");
  untrue = await createAlbum(listener, burial, "Untrue");
});

const added = (day: number) => ({ created_at: `2026-11-${String(day).padStart(2, "0")} 10:00:00.500000` });

const titles = (body: { tracks: { title: string }[] }) => body.tracks.map((track) => track.title);

async function track(title: string, extra: Record<string, unknown> = {}) {
  const id = await createTrack(listener, untrue, burial, title, extra);
  await indexTrack(id, title, "Burial", "Untrue");
  return id;
}

describe("GET /api/v1/tracks", () => {
  it("lists the user's tracks newest first, each with its album, artist and whether it has audio", async () => {
    const archangel = await track("Archangel", {
      track_number: 1,
      disc_number: 1,
      duration: 238.5,
      bitrate: 320,
      file_format: "mp3",
      file_size: 9000000,
      language: "en",
      lyrics: "Holding you",
      release_year: 2007,
      content_rating: "clean",
      ...added(1),
    });
    await track("Near Dark", added(2));
    await attachAudio(archangel, "audio-key");
    const stranger = await createUser("stranger@example.com", "secret");
    const theirArtist = await createArtist(stranger, "Someone");
    await createTrack(stranger, await createAlbum(stranger, theirArtist, "Theirs"), theirArtist, "Not Mine", added(9));

    const { status, body } = await getJson("/api/v1/tracks");

    expect(status).toBe(200);
    expect(titles(body)).toEqual(["Near Dark", "Archangel"]);
    expect(JSON.stringify(body.tracks[1])).toBe(
      JSON.stringify({
        id: archangel,
        album: { id: untrue, title: "Untrue" },
        artist: { id: burial, name: "Burial" },
        bitrate: 320,
        content_rating: "clean",
        created_at: "2026-11-01T10:00:00.500Z",
        disc_number: 1,
        duration: 238.5,
        file_format: "mp3",
        file_size: 9000000,
        has_audio: true,
        language: "en",
        lyrics: "Holding you",
        release_year: 2007,
        title: "Archangel",
        track_number: 1,
      }),
    );
    expect(body.tracks[0].has_audio).toBe(false);
    expect(body.pagination).toEqual({ page: 1, per_page: 24, total_pages: 1, total_count: 2 });
  });

  it("searches the index by every word's prefix, ignoring quotes, stars and parentheses", async () => {
    await track("Archangel", added(1));
    await track("Near Dark", added(2));
    await track("Dark Angel", added(3));

    expect(titles((await getJson("/api/v1/tracks?q=dar")).body)).toEqual(["Dark Angel", "Near Dark"]);
    expect(titles((await getJson(`/api/v1/tracks?q=${encodeURIComponent('"dar*" (ang)')}`)).body)).toEqual([
      "Dark Angel",
    ]);
    expect(titles((await getJson(`/api/v1/tracks?q=${encodeURIComponent('"*()"')}`)).body)).toHaveLength(3);
  });

  it("filters by album, artist, language and decade", async () => {
    const kode9 = await createArtist(listener, "Kode9");
    const memories = await createAlbum(listener, kode9, "Memories of the Future");
    await track("Archangel", { language: "en", release_year: 2007, ...added(1) });
    await track("Ghost Hardware", { language: "fr", release_year: 2007, ...added(2) });
    await createTrack(listener, memories, kode9, "Sine", { release_year: 2006, ...added(3) });

    expect(titles((await getJson(`/api/v1/tracks?album_id=${memories}`)).body)).toEqual(["Sine"]);
    expect(titles((await getJson(`/api/v1/tracks?artist_id=${burial}abc`)).body)).toEqual([
      "Ghost Hardware",
      "Archangel",
    ]);
    expect(titles((await getJson("/api/v1/tracks?album_id=abc")).body)).toEqual([]);
    expect(titles((await getJson("/api/v1/tracks?language=en")).body)).toEqual(["Archangel"]);
    expect(titles((await getJson("/api/v1/tracks?decade=2000s&language=fr")).body)).toEqual(["Ghost Hardware"]);
    expect(titles((await getJson("/api/v1/tracks?decade=2010")).body)).toEqual([]);
  });

  it("filters by genre, whatever its case, listing a track two users tagged once", async () => {
    const archangel = await track("Archangel", added(1));
    await track("Near Dark", added(2));
    const stranger = await createUser("stranger@example.com", "secret");
    await tag(listener, { type: "Track", id: archangel }, "dubstep");
    await tag(stranger, { type: "Track", id: archangel }, "dubstep");

    const { body } = await getJson("/api/v1/tracks?genre=DubStep");

    expect([titles(body), body.pagination.total_count]).toEqual([["Archangel"], 1]);
  });

  it("downcases the genre as Ruby does, with no final sigma", async () => {
    const archangel = await track("Archangel", added(1));
    await tag(listener, { type: "Track", id: archangel }, "σασ");

    const { body } = await getJson(`/api/v1/tracks?genre=${encodeURIComponent("ΣΑΣ")}`);

    expect(titles(body)).toEqual(["Archangel"]);
  });

  it("sorts by any column and pages", async () => {
    await track("Archangel", added(1));
    await track("Near Dark", added(2));
    await track("Etched Headplate", added(3));

    const byTitle = (await getJson("/api/v1/tracks?sort=title&direction=asc&per_page=2&page=2")).body;

    expect([titles(byTitle), byTitle.pagination.total_pages]).toEqual([["Near Dark"], 2]);
  });
});

describe("GET /api/v1/tracks/:id", () => {
  it("answers the track with its tags, in the order they were tagged", async () => {
    const archangel = await track("Archangel");
    const dubstep = await tag(listener, { type: "Track", id: archangel }, "dubstep");
    const mood = await tag(listener, { type: "Track", id: archangel }, "night", "mood");

    const { status, body } = await getJson(`/api/v1/tracks/${archangel}`);

    expect(status).toBe(200);
    expect(Object.keys(body)).toEqual([
      "id",
      "album",
      "artist",
      "bitrate",
      "content_rating",
      "created_at",
      "disc_number",
      "duration",
      "file_format",
      "file_size",
      "has_audio",
      "language",
      "lyrics",
      "release_year",
      "tags",
      "title",
      "track_number",
    ]);
    expect(JSON.stringify(body.tags)).toBe(
      JSON.stringify([
        { tagging_id: dubstep, name: "dubstep", tag_type: "genre" },
        { tagging_id: mood, name: "night", tag_type: "mood" },
      ]),
    );
  });

  it("answers 404 for another user's track, an unknown id or one that isn't a number", async () => {
    const stranger = await createUser("stranger@example.com", "secret");
    const theirArtist = await createArtist(stranger, "Someone");
    const theirs = await createTrack(
      stranger,
      await createAlbum(stranger, theirArtist, "Theirs"),
      theirArtist,
      "Not Mine",
    );

    for (const id of [String(theirs), "999999", "abc"])
      for (const path of [`/api/v1/tracks/${id}`, `/api/v1/tracks/${id}/stream`])
        expect(await getJson(path)).toEqual({
          status: 404,
          type: "application/json; charset=utf-8",
          body: { error: "Not found" },
        });
  });
});

describe("GET /api/v1/tracks/:id/stream", () => {
  it("answers the audio's permanent URL, its type and its size", async () => {
    const archangel = await track("Archangel");
    await attach("Track", archangel, "audio_file", {
      key: "audio-key",
      filename: "Archangel.mp3",
      content_type: "audio/mpeg",
    });

    const { status, body } = await getJson(`/api/v1/tracks/${archangel}/stream`);

    expect(status).toBe(200);
    expect(Object.keys(body)).toEqual(["url", "content_type", "file_size"]);
    expect(body.url).toMatch(/^https:\/\/example\.com\/rails\/active_storage\/blobs\/redirect\/[^/]+\/Archangel\.mp3$/);
    expect([body.content_type, body.file_size]).toEqual(["audio/mpeg", 1]);
  });

  it("answers 404 with its reason for a track with no audio", async () => {
    const silent = await track("Silent");

    expect(await getJson(`/api/v1/tracks/${silent}/stream`)).toMatchObject({
      status: 404,
      body: { error: "No audio file attached" },
    });
  });
});
