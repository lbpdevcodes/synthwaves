import { env } from "cloudflare:test";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attach, createAlbum, createArtist, createUser, resetLibrary } from "../support/library";
import { fakeBucket } from "../support/bucket";
import { send, sendMultipart } from "../support/rest";
import { createListener } from "../support/subsonic";

const LONG_AGO = "2026-01-01 00:00:00.000000";
const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 1, 2, 3,
]);
const TEXT = new TextEncoder().encode("not a picture");

let listener: number;
let album: number;
let bucket: ReturnType<typeof fakeBucket>;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
  album = await createAlbum(listener, await createArtist(listener, "Burial"), "Untrue", { updated_at: LONG_AGO });
  bucket = fakeBucket();
});

afterEach(() => vi.restoreAllMocks());

const all = async (sql: string) => (await env.DB.prepare(sql).all()).results;
const one = (sql: string) => env.DB.prepare(sql).first<Record<string, unknown>>();
const touched = async () => (await one(`SELECT updated_at FROM albums WHERE id = ${album}`))!.updated_at !== LONG_AGO;
const upload = (bytes: Uint8Array, filename = "cover.png", type = "image/png", id = album) => {
  const form = new FormData();
  form.append("cover_image", new File([bytes], filename, { type }));
  return sendMultipart("PUT", `/api/v1/albums/${id}/cover`, form);
};

describe("PUT /api/v1/albums/:album_id/cover", () => {
  it("stores the picture in the bucket, attaches it, touches the album, and answers the full view", async () => {
    const { status, body } = await upload(PNG);

    const blob = (await one("SELECT * FROM active_storage_blobs"))!;
    expect(status).toBe(200);
    expect(blob).toMatchObject({
      filename: "cover.png",
      content_type: "image/png",
      metadata: '{"identified":true,"analyzed":true}',
      service_name: "linode",
      byte_size: PNG.length,
      checksum: createHash("md5").update(PNG).digest("base64"),
    });
    expect(blob.key).toMatch(/^[0-9a-z]{28}$/);
    expect(await all("SELECT record_type, record_id, name, blob_id FROM active_storage_attachments")).toEqual([
      { record_type: "Album", record_id: album, name: "cover_image", blob_id: blob.id },
    ]);
    expect(bucket.object(blob.key as string)!.bytes).toEqual(PNG);
    expect(bucket.object(blob.key as string)!.headers.get("content-type")).toBe("image/png");
    expect(bucket.object(blob.key as string)!.headers.get("content-md5")).toBe(blob.checksum);
    expect(await touched()).toBe(true);
    expect(body).toMatchObject({ id: album, cover_image_url: expect.stringContaining("/cover.png") });
  });

  it("judges the type from the bytes, not the name or the type the client declares", async () => {
    await upload(PNG, "cover.jpg", "image/jpeg");

    expect((await one("SELECT content_type FROM active_storage_blobs"))!.content_type).toBe("image/png");
  });

  it("reads a file name as Rack does: percent escapes decoded, only when every % starts one", async () => {
    await upload(PNG, "50%25 off.png");
    await upload(PNG, "100%.png");

    expect(await all("SELECT filename FROM active_storage_blobs ORDER BY id")).toEqual([
      { filename: "50% off.png" },
      { filename: "100%.png" },
    ]);
  });

  it("replaces a cover, leaving the old blob for a purge", async () => {
    await attach("Album", album, "cover_image", { key: "old", filename: "old.jpg" });

    await upload(PNG);

    const attachments = await all(
      "SELECT b.key FROM active_storage_attachments a JOIN active_storage_blobs b ON b.id = a.blob_id",
    );
    expect(attachments).toEqual([{ key: expect.not.stringMatching(/^old$/) }]);
    expect(await all("SELECT key FROM active_storage_blobs WHERE key = 'old'")).toEqual([{ key: "old" }]);
    expect(await all("SELECT key FROM blob_purges")).toEqual([{ key: "old" }]);
  });

  it("refuses anything but a JPEG, PNG, GIF or WebP with 422, storing nothing", async () => {
    const refusal = { status: 422, body: { error: "cover_image must be a JPEG, PNG, GIF, or WebP image" } };

    expect(await upload(TEXT, "cover.png", "image/png")).toMatchObject(refusal);
    expect(await send("PUT", `/api/v1/albums/${album}/cover`)).toMatchObject(refusal);
    expect(
      await send("PUT", `/api/v1/albums/${album}/cover`, {
        text: "cover_image=x",
        type: "application/x-www-form-urlencoded",
      }),
    ).toMatchObject(refusal);
    expect([await all("SELECT id FROM active_storage_blobs"), bucket.requests, await touched()]).toEqual([
      [],
      [],
      false,
    ]);
  });

  it("answers 404 for another user's album, before reading the picture", async () => {
    const stranger = await createUser("stranger@example.com", "secret");
    const theirs = await createAlbum(stranger, await createArtist(stranger, "Kode9"), "Memories");

    expect(await upload(TEXT, "x.txt", "text/plain", theirs)).toMatchObject({
      status: 404,
      body: { error: "Not found" },
    });
  });
});

describe("DELETE /api/v1/albums/:album_id/cover", () => {
  const remove = (id = album) => send("DELETE", `/api/v1/albums/${id}/cover`);

  it("purges the cover's attachment and blob at once, and touches the album", async () => {
    await attach("Album", album, "cover_image", { key: "cover", filename: "cover.jpg" });

    const { status, body } = await remove();

    expect([status, body.cover_image_url]).toEqual([200, null]);
    expect([
      await all("SELECT id FROM active_storage_attachments"),
      await all("SELECT id FROM active_storage_blobs"),
    ]).toEqual([[], []]);
    expect(await touched()).toBe(true);
  });

  // Staging shares production's bucket, so only the purge sweep deletes an object, and only with its flag on.
  it("leaves the object in the bucket, recorded for the purge sweep", async () => {
    await attach("Album", album, "cover_image", { key: "cover", filename: "cover.jpg" });

    await remove();

    expect(bucket.requests).toEqual([]);
    expect(await all("SELECT key FROM blob_purges")).toEqual([{ key: "cover" }]);
  });

  it("keeps a blob another record still uses, and its object", async () => {
    await attach("Album", album, "cover_image", { key: "shared", filename: "cover.jpg" });
    const other = await createAlbum(listener, await createArtist(listener, "Kode9"), "Memories");
    await env.DB.prepare(
      `INSERT INTO active_storage_attachments (name, record_type, record_id, blob_id, created_at)
       SELECT 'cover_image', 'Album', ?, id, created_at FROM active_storage_blobs`,
    )
      .bind(other)
      .run();

    await remove();

    expect(await all("SELECT record_id FROM active_storage_attachments")).toEqual([{ record_id: other }]);
    expect(await all("SELECT key FROM active_storage_blobs")).toEqual([{ key: "shared" }]);
    expect(bucket.requests).toEqual([]);
  });

  it("destroys the blob's variant records and their attachments, leaving their blobs for a purge", async () => {
    await attach("Album", album, "cover_image", { key: "cover", filename: "cover.jpg" });
    const variant = (await env.DB.prepare(
      `INSERT INTO active_storage_variant_records (blob_id, variation_digest) SELECT id, 'digest' FROM active_storage_blobs RETURNING id`,
    ).first<number>("id"))!;
    await attach("ActiveStorage::VariantRecord", variant, "image", { key: "variant", filename: "cover.jpg" });

    await remove();

    expect(await all("SELECT id FROM active_storage_variant_records")).toEqual([]);
    expect(await all("SELECT id FROM active_storage_attachments")).toEqual([]);
    expect(await all("SELECT key FROM active_storage_blobs")).toEqual([{ key: "variant" }]);
    expect(await all("SELECT key FROM blob_purges ORDER BY key")).toEqual([{ key: "cover" }, { key: "variant" }]);
  });

  it("changes nothing for an album without a cover", async () => {
    const { status } = await remove();

    expect([status, await touched(), bucket.requests]).toEqual([200, false, []]);
  });

  it("answers 404 for another user's album", async () => {
    const stranger = await createUser("stranger@example.com", "secret");
    const theirs = await createAlbum(stranger, await createArtist(stranger, "Kode9"), "Memories");

    expect(await remove(theirs)).toMatchObject({ status: 404, body: { error: "Not found" } });
  });
});
