import type { Context } from "hono";
import { railsTimestamp } from "../lib/rails-time";
import { attachedBlob } from "../storage/attachments";
import { putObject } from "../storage/bucket";
import { contentType } from "../storage/marcel";
import { attachBlob, newBlob, purgeBlob } from "../storage/uploads";
import { fullAlbum } from "./albums";
import type { SignedIn } from "./authentication";
import { attachmentOf } from "./cascade";
import { railsParams } from "./rails-params";
import { findOwned } from "./records";
import { json } from "./respond";
import type { AlbumRow } from "./serializers";

// AlbumCoversController#update: the album (404), then a picture judged by its bytes. Attaching replaces
// the cover's attachment and touches the album; the old blob waits for PurgeJob (SYN-153). Rails writes
// the rows, then uploads after the commit; the Worker uploads first, so a failed upload leaves no row.
export async function updateCover(c: Context<SignedIn>): Promise<Response> {
  const params = await railsParams(c);
  const album = await findOwned<AlbumRow>(c, "albums", c.req.param("album_id") ?? "");
  if (!album) return json({ error: "Not found" }, 404);
  const file = params.cover_image;
  const bytes = file instanceof File ? new Uint8Array(await file.arrayBuffer()) : null;
  if (!(file instanceof File) || !bytes || !IMAGE_TYPES.has(contentType({ bytes })))
    return json({ error: "cover_image must be a JPEG, PNG, GIF, or WebP image" }, 422);

  const blob = newBlob(file, bytes);
  await putObject(c.env, blob.key, bytes, blob.content_type, blob.checksum);
  const now = railsTimestamp(new Date());
  await c.env.DB.batch([
    ...attachmentOf(c.env.DB, "Album", "cover_image", String(album.id)),
    ...attachBlob(c.env.DB, blob, { type: "Album", id: album.id, name: "cover_image" }, now),
    touch(c.env.DB, album.id, now),
  ]);
  return json(await fullAlbum(c, (await findOwned<AlbumRow>(c, "albums", album.id))!));
}

// AlbumCoversController#destroy: cover_image.purge, at once. The attachment goes and the album is
// touched, then Blob#purge takes the blob's row unless another attachment still uses it. Its object
// waits for the purge sweep (purges.ts), since staging shares production's bucket.
export async function destroyCover(c: Context<SignedIn>): Promise<Response> {
  await railsParams(c);
  const album = await findOwned<AlbumRow>(c, "albums", c.req.param("album_id") ?? "");
  if (!album) return json({ error: "Not found" }, 404);
  const blob = await attachedBlob(c.env.DB, "Album", album.id, "cover_image");
  if (blob) {
    const now = railsTimestamp(new Date());
    await c.env.DB.batch([
      ...attachmentOf(c.env.DB, "Album", "cover_image", String(album.id)),
      touch(c.env.DB, album.id, now),
    ]);
    await purgeBlob(c.env.DB, blob.id);
  }
  return json(await fullAlbum(c, (await findOwned<AlbumRow>(c, "albums", album.id))!));
}

// Judged from the file's bytes alone, since the client declares whatever type it likes.
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);

const touch = (db: D1Database, albumId: number, now: string) =>
  db.prepare(`UPDATE "albums" SET "updated_at" = ? WHERE "albums"."id" = ?`).bind(now, albumId);
