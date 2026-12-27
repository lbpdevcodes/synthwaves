import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { attach, createAlbum, createArtist, createTrack, createUser, favorite, resetLibrary } from "../support/library";
import { send, sendJson } from "../support/rest";
import { createListener } from "../support/subsonic";

let listener: number;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
});

const LONG_AGO = "2026-01-01 00:00:00.000000";
const all = async (sql: string) => (await env.DB.prepare(sql).all()).results;
const one = (sql: string) => env.DB.prepare(sql).first<Record<string, unknown>>();
const count = async (table: string) =>
  (await env.DB.prepare(`SELECT count(*) AS n FROM "${table}"`).first<number>("n"))!;
// The rows a merge added to tracks_search, in the order it added them.
const indexedSince = (rowid: number) =>
  all(
    `SELECT track_id, track_title, artist_name, album_title FROM tracks_search WHERE rowid > ${rowid} ORDER BY rowid`,
  );
const lastRowid = async () =>
  (await env.DB.prepare("SELECT coalesce(max(rowid), 0) AS n FROM tracks_search").first<number>("n"))!;
const track = (album: number, artist: number, title: string) =>
  createTrack(listener, album, artist, title, { updated_at: LONG_AGO });
const cover = (album: number, key: string) => attach("Album", album, "cover_image", { key, filename: `${key}.jpg` });
const coverKey = async (album: number) =>
  (
    await one(`SELECT b.key FROM active_storage_attachments a JOIN active_storage_blobs b ON b.id = a.blob_id
      WHERE a.record_type = 'Album' AND a.record_id = ${album} AND a.name = 'cover_image'`)
  )?.key ?? null;

describe("POST /api/v1/albums/:album_id/merge", () => {
  let burial: number;
  let kode9: number;
  let untrue: number;
  let untrueDeluxe: number;

  beforeEach(async () => {
    burial = await createArtist(listener, "Burial");
    kode9 = await createArtist(listener, "Kode9");
    untrue = await createAlbum(listener, burial, "Untrue", { updated_at: LONG_AGO });
    untrueDeluxe = await createAlbum(listener, kode9, "Untrue (Deluxe)");
  });

  const merge = (survivor: number, source: unknown) =>
    sendJson("POST", `/api/v1/albums/${survivor}/merge`, { source_album_id: source });

  it("moves the source's tracks to the survivor and its artist, indexes them in id order, and destroys the source", async () => {
    const nearDark = await track(untrueDeluxe, kode9, "Near Dark");
    const archangel = await track(untrueDeluxe, burial, "Archangel");
    const since = await lastRowid();

    const { status, body } = await merge(untrue, untrueDeluxe);

    expect(status).toBe(200);
    expect(body).toMatchObject({ id: untrue, title: "Untrue", artist: { id: burial, name: "Burial" } });
    expect(await all("SELECT id, album_id, artist_id FROM tracks ORDER BY id")).toEqual([
      { id: nearDark, album_id: untrue, artist_id: burial },
      { id: archangel, album_id: untrue, artist_id: burial },
    ]);
    expect(await all("SELECT id FROM albums")).toEqual([{ id: untrue }]);
    expect(await indexedSince(since)).toEqual([
      { track_id: nearDark, track_title: "Near Dark", artist_name: "Burial", album_title: "Untrue" },
      { track_id: archangel, track_title: "Archangel", artist_name: "Burial", album_title: "Untrue" },
    ]);
    expect((await one(`SELECT updated_at FROM tracks WHERE id = ${nearDark}`))!.updated_at).not.toBe(LONG_AGO);
  });

  it("gives a survivor without a cover the source's cover, and touches it", async () => {
    await cover(untrueDeluxe, "deluxe");

    await merge(untrue, untrueDeluxe);

    expect(await coverKey(untrue)).toBe("deluxe");
    expect((await one(`SELECT updated_at FROM albums WHERE id = ${untrue}`))!.updated_at).not.toBe(LONG_AGO);
    expect([await count("active_storage_attachments"), await count("active_storage_blobs")]).toEqual([1, 1]);
  });

  it("keeps the survivor's own cover", async () => {
    await cover(untrue, "untrue");
    await cover(untrueDeluxe, "deluxe");

    await merge(untrue, untrueDeluxe);

    expect(await coverKey(untrue)).toBe("untrue");
    expect((await one(`SELECT updated_at FROM albums WHERE id = ${untrue}`))!.updated_at).toBe(LONG_AGO);
    expect([await count("active_storage_attachments"), await count("active_storage_blobs")]).toEqual([1, 2]);
  });

  it("refuses to merge an album into itself", async () => {
    expect(await merge(untrue, String(untrue))).toMatchObject({
      status: 422,
      body: { error: "Cannot merge an album into itself." },
    });
  });

  it("answers 404 for an album outside the user's library, on either side", async () => {
    const stranger = await createUser("stranger@example.com", "secret");
    const theirs = await createAlbum(stranger, await createArtist(stranger, "Kode9"), "Memories");

    for (const [survivor, source] of [
      [theirs, untrue],
      [untrue, theirs],
      [999999, untrue],
      [untrue, 999999],
    ])
      expect(await merge(survivor!, source)).toMatchObject({ status: 404, body: { error: "Not found" } });
    expect(await count("albums")).toBe(3);
  });
});

describe("POST /api/v1/artists/:artist_id/merge", () => {
  let target: number;
  let source: number;

  beforeEach(async () => {
    target = await createArtist(listener, "Bob Seger & The Silver Bullet Band");
    source = await createArtist(listener, "Bob Seger");
  });

  const merge = (survivor: number, from: unknown) =>
    sendJson("POST", `/api/v1/artists/${survivor}/merge`, { source_artist_id: from });

  describe("with twins, moved albums and guest credits", () => {
    let twin: number;
    let moved: number;
    let elsewhere: number;
    let tracks: Record<string, number>;

    beforeEach(async () => {
      const strangerInTown = await createAlbum(listener, target, "Stranger In Town");
      const sourceTown = await createAlbum(listener, source, "Stranger In Town");
      moved = await createAlbum(listener, source, "Live Boston 1977", { updated_at: LONG_AGO });
      const roxette = await createArtist(listener, "Roxette");
      elsewhere = await createAlbum(listener, roxette, "Joyride");
      twin = strangerInTown;
      tracks = {
        hollywood: await track(sourceTown, target, "Hollywood Nights"),
        stillTheSame: await track(sourceTown, source, "Still The Same"),
        nightMoves: await track(moved, source, "Night Moves"),
        guest: await track(moved, roxette, "It Must Have Been Love"),
        mainstreet: await track(moved, source, "Mainstreet"),
        cameo: await track(elsewhere, source, "Cameo"),
      };
    });

    it("folds the twin into the target's album, moves the rest, and destroys the source", async () => {
      const { status, body } = await merge(target, source);

      expect(status).toBe(200);
      expect(body).toMatchObject({ id: target, name: "Bob Seger & The Silver Bullet Band", albums_count: 2 });
      expect(await all("SELECT id, artist_id FROM albums ORDER BY id")).toEqual([
        { id: twin, artist_id: target },
        { id: moved, artist_id: target },
        { id: elsewhere, artist_id: expect.any(Number) },
      ]);
      expect(await all("SELECT id FROM artists ORDER BY id")).toEqual([{ id: target }, { id: expect.any(Number) }]);
      expect(await all(`SELECT title, album_id, artist_id FROM tracks ORDER BY id`)).toEqual([
        { title: "Hollywood Nights", album_id: twin, artist_id: target },
        { title: "Still The Same", album_id: twin, artist_id: target },
        { title: "Night Moves", album_id: moved, artist_id: target },
        { title: "It Must Have Been Love", album_id: moved, artist_id: target },
        { title: "Mainstreet", album_id: moved, artist_id: target },
        { title: "Cameo", album_id: elsewhere, artist_id: target },
      ]);
    });

    it("indexes in Rails' commit order: each album by id, then the tracks the sweep moved", async () => {
      const since = await lastRowid();

      await merge(target, source);

      expect((await indexedSince(since)).map((row) => row.track_id)).toEqual([
        tracks.hollywood,
        tracks.stillTheSame,
        tracks.nightMoves,
        tracks.guest,
        tracks.mainstreet,
        tracks.nightMoves,
        tracks.mainstreet,
        tracks.cameo,
      ]);
      expect((await indexedSince(since))[3]).toEqual({
        track_id: tracks.guest,
        track_title: "It Must Have Been Love",
        artist_name: "Bob Seger & The Silver Bullet Band",
        album_title: "Live Boston 1977",
      });
    });

    it("stamps the tracks it saves, and leaves a guest track the reassign moves unstamped", async () => {
      await merge(target, source);

      const stamps = await all(`SELECT id, updated_at FROM tracks ORDER BY id`);
      const stamped = (id: number) => stamps.find((row) => row.id === id)!.updated_at !== LONG_AGO;
      expect(Object.fromEntries(Object.entries(tracks).map(([name, id]) => [name, stamped(id)]))).toEqual({
        hollywood: true,
        stillTheSame: true,
        nightMoves: true,
        guest: false,
        mainstreet: true,
        cameo: true,
      });
      expect((await one(`SELECT updated_at FROM albums WHERE id = ${moved}`))!.updated_at).not.toBe(LONG_AGO);
    });
  });

  it("gives a twin without a cover the source album's cover", async () => {
    const twin = await createAlbum(listener, target, "Night Moves");
    const sourceTwin = await createAlbum(listener, source, "Night Moves");
    await cover(sourceTwin, "night-moves");

    await merge(target, source);

    expect(await coverKey(twin)).toBe("night-moves");
  });

  it("moves the source's favorites to the target, unless the user already favorites the target", async () => {
    const other = await createArtist(listener, "Bob Seger (Live)");
    await favorite(listener, "Artist", source, LONG_AGO);

    await merge(target, source);
    await favorite(listener, "Artist", other, LONG_AGO);
    await merge(target, other);

    expect(await all("SELECT favorable_type, favorable_id FROM favorites")).toEqual([
      { favorable_type: "Artist", favorable_id: target },
    ]);
    expect((await one("SELECT updated_at FROM favorites"))!.updated_at).not.toBe(LONG_AGO);
  });

  it("refuses to merge an artist into itself", async () => {
    expect(await merge(target, target)).toMatchObject({
      status: 422,
      body: { error: "Cannot merge an artist into itself." },
    });
  });

  it("finds nothing for a missing, empty, hash or partly unknown source id", async () => {
    for (const from of [undefined, "", { a: 1 }, [source, 999999]])
      expect(await merge(target, from)).toMatchObject({ status: 404, body: { error: "Not found" } });
    expect(await count("artists")).toBe(2);
  });

  it("crashes, as Rails does, on a list of source ids that all exist, or none", async () => {
    expect((await merge(target, [source])).status).toBe(500);
    expect((await merge(target, [])).status).toBe(500);
    expect(await count("artists")).toBe(2);
  });

  it("reads a source id sent as a file as no id", async () => {
    const boundary = "boundary";
    const { status } = await send("POST", `/api/v1/artists/${target}/merge`, {
      text: `--${boundary}\r\nContent-Disposition: form-data; name="source_artist_id"; filename="1"\r\nContent-Type: text/plain\r\n\r\n${source}\r\n--${boundary}--\r\n`,
      type: `multipart/form-data; boundary=${boundary}`,
    });

    expect(status).toBe(404);
  });

  it("answers 400 for a body that doesn't parse, before looking for the artists", async () => {
    expect((await send("POST", "/api/v1/artists/999999/merge", { text: "{", type: "application/json" })).status).toBe(
      400,
    );
  });
});
