import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encryptField } from "../../src/crypto/field-encryption";
import { testBucket, type TestBucket } from "../support/bucket";
import { fakeNetwork } from "../support/network";
import { countQueries } from "../support/d1-queries";
import { addToPlaylist, attachAudio, createArtist, createPlaylist, resetLibrary } from "../support/library";
import { sendJson } from "../support/rest";
import { createListener } from "../support/subsonic";
import { fakeYoutube, JPEG, type FakePlaylist, type FakeVideo } from "../support/youtube";

const NOTE = "Provided to YouTube by Epic\n\nMore Than a Feeling · Boston\n\nBoston\n\n℗ 1976 Epic Records";
const THUMBNAIL = "https://i.ytimg.com/vi/rip/hqdefault.jpg";

const PLAYLISTS: Record<string, FakePlaylist> = {
  PLmix: {
    title: "Road Trip",
    channel: "Curator",
    items: [
      { id: "vNote0000001", title: "More Than a Feeling" },
      { id: "vParsed00001", title: "Daft Punk - One More Time (Official Video)" },
      { id: "vBare0000001", title: "Late Night Jam" },
    ],
  },
  PLrip: {
    title: "FULL ALBUM - Discovery (Daft Punk) (2001)",
    channel: "Uploader",
    thumbnail: THUMBNAIL,
    items: [
      { id: "vRip00000001", title: "One More Time" },
      { id: "vRip00000002", title: "Aerodynamic" },
    ],
  },
  PLshow: {
    title: "Season One",
    channel: "Talk Show",
    thumbnail: THUMBNAIL,
    items: [
      { id: "vEp000000001", title: "Pilot" },
      { id: "vEp000000002", title: "Guest Star - Episode Two" },
    ],
  },
  PLempty: { title: "Nothing Yet", channel: "Nobody", items: [] },
  PLtaken: {
    title: "Taken Mix",
    channel: "Curator",
    items: [
      { id: "vBefore00001", title: "Before Band - First Song" },
      { id: "vTaken000001", title: "Ünïcode Band - Second Song" },
      { id: "vAfter000001", title: "After Band - Third Song" },
    ],
  },
  PLodd: {
    title: "Odd Ones",
    channel: "Curator",
    items: [
      { id: null, title: "Deleted video" },
      { id: "vGone0000001", title: "Private video" },
      { id: "vParsed00001", title: "Daft Punk - One More Time" },
      { id: "vParsed00001", title: "Daft Punk - One More Time" },
    ],
  },
};

const VIDEOS: Record<string, FakeVideo> = {
  vNote0000001: { channel: "Boston - Topic", description: NOTE, duration: "PT4M45S" },
  vParsed00001: { channel: "DaftPunkVEVO", duration: "PT5M20S" },
  vBare0000001: { channel: "Night Owl", duration: "PT1H2M3S" },
  vRip00000001: { channel: "Uploader", duration: "PT5M" },
  vRip00000002: { channel: "Uploader", duration: "PT3M27S" },
  vEp000000001: { channel: "Talk Show", duration: "PT30M" },
  vEp000000002: { channel: "Talk Show", duration: "PT31M" },
  vBefore00001: { channel: "Before Band", duration: "PT3M" },
  vTaken000001: { channel: "Ünïcode Band", duration: "PT3M" },
  vAfter000001: { channel: "After Band", duration: "PT3M" },
};

const FAILURES = {
  PLquota: () =>
    Response.json({ error: { message: "The request cannot be completed: quota exceeded." } }, { status: 403 }),
  PLsilent: () => Response.json({}, { status: 403 }),
};

let listener: number;
let youtube: ReturnType<typeof fakeYoutube>;
let bucket: TestBucket;

const setKey = async (key: string | null) =>
  env.DB.prepare(`UPDATE users SET youtube_api_key = ? WHERE id = ?`)
    .bind(key === null ? null : await encryptField(key, env.FIELD_ENCRYPTION_KEY), listener)
    .run();

const useYoutube = async (options: Parameters<typeof fakeYoutube>[2] = {}) => {
  youtube = fakeYoutube(PLAYLISTS, VIDEOS, { failures: FAILURES, ...options });
  vi.restoreAllMocks();
  bucket = await testBucket();
  fakeNetwork(youtube.handle);
};

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
  await setKey("yt-test-key");
  await useYoutube();
});

afterEach(() => vi.restoreAllMocks());

const url = (id: string) => `https://www.youtube.com/playlist?list=${id}`;
const importing = (body: Record<string, unknown>) => sendJson("POST", "/api/v1/youtube_imports", body);
const all = async <Row = Record<string, unknown>>(sql: string) => (await env.DB.prepare(sql).all<Row>()).results;
const tracks = () =>
  all<{ id: number; title: string; artist: string; album: string; track_number: number | null }>(
    `SELECT tracks.id, tracks.title, artists.name AS artist, albums.title AS album, tracks.track_number, tracks.release_year,
       tracks.duration, tracks.youtube_video_id FROM tracks JOIN artists ON artists.id = tracks.artist_id
       JOIN albums ON albums.id = tracks.album_id ORDER BY tracks.id`,
  );

describe("POST /api/v1/youtube_imports refuses", () => {
  it("a URL that names no playlist, before asking YouTube", async () => {
    const answer = await importing({ url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" });

    expect([answer.status, answer.body]).toEqual([422, { error: "Invalid YouTube playlist URL" }]);
    expect(youtube.requests).toEqual([]);
  });

  it("no URL at all", async () => {
    const answer = await importing({});

    expect([answer.status, answer.body]).toEqual([422, { error: "Invalid YouTube playlist URL" }]);
  });

  it("a user with no YouTube API key, since the Worker can't run yt-dlp", async () => {
    await setKey(null);

    const answer = await importing({ url: url("PLmix") });

    expect([answer.status, answer.body]).toEqual([422, { error: "YouTube API key not configured" }]);
  });

  it("with YouTube's own message when the API refuses", async () => {
    const answer = await importing({ url: url("PLquota") });

    expect([answer.status, answer.body]).toEqual([422, { error: "The request cannot be completed: quota exceeded." }]);
  });

  it("with the status when YouTube refuses without a message", async () => {
    const answer = await importing({ url: url("PLsilent") });

    expect([answer.status, answer.body]).toEqual([422, { error: "YouTube API error (403 Forbidden)" }]);
  });

  it("a playlist YouTube doesn't know", async () => {
    const answer = await importing({ url: url("PLnowhere") });

    expect([answer.status, answer.body]).toEqual([422, { error: "Playlist not found" }]);
  });

  it("an empty playlist, filing nothing", async () => {
    const answer = await importing({ url: url("PLempty") });

    expect([answer.status, answer.body]).toEqual([422, { error: "No videos found in that playlist" }]);
    expect(await all("SELECT id FROM playlists")).toEqual([]);
  });
});

describe("POST /api/v1/youtube_imports files music", () => {
  it("asks YouTube with the user's own key", async () => {
    await importing({ url: url("PLmix") });

    expect(new Set(youtube.requests.map((request) => request.searchParams.get("key")))).toEqual(
      new Set(["yt-test-key"]),
    );
  });

  it("under the artist, album and year a Topic upload's release note names", async () => {
    await importing({ url: url("PLmix") });

    expect((await tracks())[0]).toMatchObject({
      title: "More Than a Feeling",
      artist: "Boston",
      album: "Boston",
      release_year: 1976,
      duration: 285,
      youtube_video_id: "vNote0000001",
      track_number: null,
    });
  });

  it("an Artist - Title video under the artist's Singles", async () => {
    await importing({ url: url("PLmix") });

    expect((await tracks())[1]).toMatchObject({ title: "One More Time", artist: "Daft Punk", album: "Singles" });
  });

  it("a bare title under the video's own channel, never the playlist owner", async () => {
    await importing({ url: url("PLmix") });

    expect((await tracks())[2]).toMatchObject({ title: "Late Night Jam", artist: "Night Owl", duration: 3723 });
  });

  it("under an artist the user has, whatever its case", async () => {
    const artist = await createArtist(listener, "daft punk");

    await importing({ url: url("PLmix") });

    expect(await all(`SELECT id FROM artists WHERE LOWER(name) = 'daft punk'`)).toEqual([{ id: artist }]);
    expect((await tracks())[1]).toMatchObject({ title: "One More Time", artist: "daft punk" });
  });

  it("and indexes each new track for search", async () => {
    await importing({ url: url("PLmix") });

    expect(await all(`SELECT track_title, artist_name, album_title FROM tracks_search ORDER BY track_id`)).toEqual([
      { track_title: "More Than a Feeling", artist_name: "Boston", album_title: "Boston" },
      { track_title: "One More Time", artist_name: "Daft Punk", album_title: "Singles" },
      { track_title: "Late Night Jam", artist_name: "Night Owl", album_title: "Singles" },
    ]);
  });

  it("into a playlist named after the YouTube playlist, in playlist order", async () => {
    await importing({ url: url("PLmix") });

    const filed = await tracks();
    expect(filed).toHaveLength(3);
    expect(
      await all(`SELECT playlists.name, track_id, position FROM playlist_tracks
        JOIN playlists ON playlists.id = playlist_id ORDER BY position`),
    ).toEqual(filed.map((track, index) => ({ name: "Road Trip", track_id: track.id, position: index + 1 })));
  });

  it("and answers the import's summary", async () => {
    const answer = await importing({ url: url("PLmix") });

    const filed = await tracks();
    const playlist = (await all<{ id: number }>(`SELECT id FROM playlists`))[0]!.id;
    expect([answer.status, answer.body]).toEqual([
      201,
      {
        album_id: null,
        playlist_id: playlist,
        title: "Road Trip",
        track_count: 3,
        track_ids: filed.map((track) => track.id),
        tracks_missing_audio: 3,
        missing_audio: filed.map((track) => ({
          id: track.id,
          title: track.title,
          youtube_video_id: (track as unknown as { youtube_video_id: string }).youtube_video_id,
        })),
      },
    ]);
  });

  it("again without filing a video twice or making a second playlist", async () => {
    const first = await importing({ url: url("PLmix") });
    const tracksBefore = await tracks();

    const second = await importing({ url: url("PLmix") });

    expect(await tracks()).toEqual(tracksBefore);
    expect((second.body as { track_ids: number[] }).track_ids).toEqual(
      (first.body as { track_ids: number[] }).track_ids,
    );
    expect(await all(`SELECT count(*) AS n FROM playlist_tracks`)).toEqual([{ n: 3 }]);
    expect(await all(`SELECT count(*) AS n FROM playlists`)).toEqual([{ n: 1 }]);
  });

  it("leaving a track that has audio out of missing_audio", async () => {
    const first = await importing({ url: url("PLmix") });
    const [withAudio] = (first.body as { track_ids: number[] }).track_ids;
    await attachAudio(withAudio!);

    const second = await importing({ url: url("PLmix") });

    expect(second.body).toMatchObject({ tracks_missing_audio: 2 });
    expect((second.body as { missing_audio: { id: number }[] }).missing_audio.map((track) => track.id)).not.toContain(
      withAudio,
    );
  });

  it("past a missing video id, a video with no details, and a video listed twice", async () => {
    const answer = await importing({ url: url("PLodd") });

    const filed = await tracks();
    expect(filed.map((track) => [track.title, track.artist])).toEqual([
      ["Private video", "Unknown Artist"],
      ["One More Time", "Daft Punk"],
    ]);
    const ids = filed.map((track) => track.id);
    expect(answer.body).toMatchObject({ track_count: 3, track_ids: [ids[0], ids[1], ids[1]] });
    expect(await all(`SELECT track_id, position FROM playlist_tracks ORDER BY position`)).toEqual([
      { track_id: ids[0], position: 1 },
      { track_id: ids[1], position: 2 },
      { track_id: ids[1], position: 3 },
    ]);
  });

  it("reading every page of a long playlist and every video's details", async () => {
    await useYoutube({ pageSize: 2 });

    const answer = await importing({ url: url("PLmix") });

    expect(answer.body).toMatchObject({ track_count: 3 });
    expect(youtube.requests.filter((request) => request.pathname.endsWith("/playlistItems"))).toHaveLength(2);
    expect((await tracks()).map((track) => track.artist)).toEqual(["Boston", "Daft Punk", "Night Owl"]);
  });
});

describe("POST /api/v1/youtube_imports files a long playlist", () => {
  // A Worker invocation may run 1,000 D1 queries, and the copy holds a 1,323-track YouTube playlist.
  it("of 1,100 new videos in under 1,000 D1 queries", async () => {
    const items = Array.from({ length: 1100 }, (_, i) => ({
      id: `vLong${String(i).padStart(7, "0")}`,
      title: `Artist ${i % 40} - Song ${i}`,
    }));
    const videos = Object.fromEntries(items.map((item) => [item.id, { channel: "Uploader", duration: "PT3M" }]));
    youtube = fakeYoutube({ PLlong: { title: "Everything", channel: "Curator", items } }, videos);
    vi.restoreAllMocks();
    bucket = await testBucket();
    fakeNetwork(youtube.handle);
    const queries = countQueries(env.DB);

    const answer = await importing({ url: url("PLlong") });

    expect(answer.body).toMatchObject({ track_count: 1100 });
    expect(queries()).toBeLessThan(1000);
    expect(await env.DB.prepare(`SELECT COUNT(*) AS n FROM tracks`).first("n")).toBe(1100);
  });
});

describe("POST /api/v1/youtube_imports stops at an artist name taken under another case", () => {
  // SQLite's LOWER folds ASCII only, so "Ünïcode Band" isn't found and making it breaks the unique index.
  it("keeping the videos filed before it, as Rails does", async () => {
    await createArtist(listener, "Ünïcode Band");

    const answer = await importing({ url: url("PLtaken") });

    expect(answer.status).toBe(422);
    expect((await tracks()).map((track) => track.title)).toEqual(["First Song"]);
  });
});

describe("POST /api/v1/youtube_imports files a full-album rip", () => {
  it("as its own album under the artist the playlist names, numbered in playlist order", async () => {
    const answer = await importing({ url: url("PLrip") });

    const filed = await tracks();
    expect(filed.map((track) => [track.title, track.artist, track.album, track.track_number])).toEqual([
      ["One More Time", "Daft Punk", "FULL ALBUM - Discovery (Daft Punk) (2001)", 1],
      ["Aerodynamic", "Daft Punk", "FULL ALBUM - Discovery (Daft Punk) (2001)", 2],
    ]);
    const album = (await all<{ id: number }>(`SELECT id FROM albums`))[0]!.id;
    expect(answer.body).toMatchObject({ album_id: album });
  });

  it("giving the album the playlist's URL and its thumbnail as the cover", async () => {
    await importing({ url: url("PLrip") });

    expect(await all(`SELECT youtube_playlist_url FROM albums`)).toEqual([{ youtube_playlist_url: url("PLrip") }]);
    const covers = await all<{ key: string; filename: string; content_type: string }>(
      `SELECT blobs.key, blobs.filename, blobs.content_type FROM active_storage_attachments attachments
       JOIN active_storage_blobs blobs ON blobs.id = attachments.blob_id
       WHERE attachments.record_type = 'Album' AND attachments.name = 'cover_image'`,
    );
    expect(covers).toMatchObject([{ filename: "cover.jpg", content_type: "image/jpeg" }]);
    expect((await bucket.object(covers[0]!.key))?.bytes).toEqual(JPEG);
  });

  it("once, however often it is imported", async () => {
    await importing({ url: url("PLrip") });
    await importing({ url: url("PLrip") });

    expect(await all(`SELECT count(*) AS n FROM active_storage_attachments`)).toEqual([{ n: 1 }]);
  });

  it("without a cover when the thumbnail can't be fetched", async () => {
    PLAYLISTS.PLripless = { ...PLAYLISTS.PLrip!, thumbnail: "https://i.ytimg.com/vi/missing/hqdefault.jpg" };

    const answer = await importing({ url: url("PLripless") });

    expect(answer.status).toBe(201);
    expect(await all(`SELECT count(*) AS n FROM active_storage_attachments`)).toEqual([{ n: 0 }]);
    delete PLAYLISTS.PLripless;
  });
});

describe("POST /api/v1/youtube_imports files a podcast", () => {
  it("under the channel, every episode in one album named for the playlist", async () => {
    const answer = await importing({ url: url("PLshow"), category: "podcast" });

    const filed = await tracks();
    expect(filed.map((track) => [track.title, track.artist, track.album, track.track_number])).toEqual([
      ["Pilot", "Talk Show", "Season One", 1],
      ["Episode Two", "Guest Star", "Season One", 2],
    ]);
    expect(await all(`SELECT name, category FROM artists ORDER BY id`)).toEqual([
      { name: "Talk Show", category: "podcast" },
      { name: "Guest Star", category: "podcast" },
    ]);
    expect(answer.body).toMatchObject({ album_id: filed[0]!.id && expect.any(Number), playlist_id: null });
  });

  it("in no playlist unless one is named", async () => {
    const answer = await importing({ url: url("PLshow"), category: "podcast" });

    expect(answer).toMatchObject({ status: 201, body: { track_count: 2, playlist_id: null } });
    expect(await all(`SELECT id FROM playlists`)).toEqual([]);
  });

  it("into the playlist new_playlist_name names", async () => {
    const answer = await importing({ url: url("PLshow"), category: "podcast", new_playlist_name: "Commute" });

    const [playlist] = await all<{ id: number; name: string }>(`SELECT id, name FROM playlists`);
    expect(playlist).toMatchObject({ name: "Commute" });
    expect(answer.body).toMatchObject({ playlist_id: playlist!.id });
  });
});

describe("POST /api/v1/youtube_imports picks the playlist", () => {
  it("playlist_id names, adding after its last track", async () => {
    const playlist = await createPlaylist(listener, "Favourites");
    const first = await importing({ url: url("PLrip"), new_playlist_name: "Scratch" });
    await addToPlaylist(playlist, (first.body as { track_ids: number[] }).track_ids[0]!, 7);

    const answer = await importing({ url: url("PLmix"), playlist_id: playlist });

    expect(answer.body).toMatchObject({ playlist_id: playlist });
    expect(await all(`SELECT position FROM playlist_tracks WHERE playlist_id = ${playlist} ORDER BY position`)).toEqual(
      [{ position: 7 }, { position: 8 }, { position: 9 }, { position: 10 }],
    );
  });

  it("none when playlist_id names no playlist of the user's", async () => {
    const answer = await importing({ url: url("PLmix"), playlist_id: 999999 });

    expect(answer.body).toMatchObject({ playlist_id: null });
    expect(await all(`SELECT id FROM playlists`)).toEqual([]);
  });

  it("none for a category that is neither music nor podcast, which still files as music", async () => {
    const answer = await importing({ url: url("PLmix"), category: "audiobook" });

    expect(answer.body).toMatchObject({ playlist_id: null, track_count: 3 });
    expect((await tracks())[1]).toMatchObject({ album: "Singles" });
  });
});

describe("MusicBrainz enrichment of what an import files", () => {
  const waiting = () =>
    all<{ record_id: number }>(`SELECT record_id FROM pending_work WHERE kind = 'musicbrainz' ORDER BY id`);

  it("queues each new track, and none for a video already filed", async () => {
    await importing({ url: url("PLmix") });
    const filed = (await tracks()).map((track) => ({ record_id: track.id }));

    await importing({ url: url("PLmix") });

    expect(filed.length).toBeGreaterThan(0);
    expect(await waiting()).toEqual(filed);
  });
});
