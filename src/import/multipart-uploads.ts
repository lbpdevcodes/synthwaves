import type { Context } from "hono";
import { signedBlobId, verifiedBlobId } from "../storage/blob-redirect";
import { partUrl } from "../storage/files";
import {
  abortUpload,
  completeUpload,
  MultipartError,
  PART_NUMBERS,
  PART_SIZE,
  startUpload,
} from "../storage/multipart";
import type { SignedIn } from "../rest/authentication";
import { castText } from "../rest/active-model";
import { isHash, paramToS, RailsCrash, railsParams, scalarParam, type ParamHash } from "../rest/rails-params";
import { json } from "../rest/respond";
import { toInteger } from "../rest/track-uploads";
import { directBlob, insertBlob, required, Unprocessable } from "./direct-uploads";

// API::Import::MultipartUploadsController and its parts and completion (bin/import_video, for a file
// too large for one request). Each step answers 422 with the reason when a param is missing, the blob's signature is
// wrong, or storage refuses it (MultipartUploadRequest).

// create: the blob, and its upload started. Without the upload the blob would be an orphan, so the blob
// is saved only once storage has started it.
export const startMultipartUpload = unprocessable(async (c, params) => {
  for (const key of ["filename", "byte_size", "checksum"]) required(params, key);
  const blob = directBlob(params);
  if (blob.byteSize > PART_SIZE * PART_NUMBERS.max) throw new Unprocessable("storage doesn't take a file that large");
  const uploadId = await startUpload(c.env, blob.key, blob.contentType);
  const id = await insertBlob(c.env.DB, blob);
  return json({ signed_id: await signedBlobId(c.env, id), upload_id: uploadId, part_size: PART_SIZE }, 201);
});

// parts#create: a link to PUT one part to, for its size and checksum.
export const signPart = unprocessable(async (c, params) => {
  const upload = await findUpload(c, params);
  const number = toInteger(required(params, "part_number"))!;
  const size = required(params, "byte_size");
  const checksum = required(params, "checksum");
  if (number < PART_NUMBERS.min || number > PART_NUMBERS.max)
    throw new Unprocessable(`part number ${number} is outside ${PART_NUMBERS.min} to ${PART_NUMBERS.max}`);
  const url = await partUrl(c.env, new URL(c.req.url).origin, {
    key: upload.key,
    uploadId: upload.id,
    number,
    byteSize: toInteger(size)!,
    checksum: paramToS(checksum),
  });
  return json({ url, headers: { "Content-MD5": checksum } }, 201);
});

// completion#create: the parts joined, and the size storage holds checked against the blob's.
export const completeMultipartUpload = unprocessable(async (c, params) => {
  const upload = await findUpload(c, params);
  const parts = required(params, "parts");
  if (!Array.isArray(parts)) throw new RailsCrash("undefined method 'map' for the parts");
  const listed = parts.map((part) => {
    if (!isHash(part)) throw new RailsCrash("undefined method 'require' for a part that isn't a hash");
    return { number: toInteger(required(part, "part_number"))!, etag: paramToS(required(part, "etag")) };
  });
  await completeUpload(c.env, upload.key, upload.id, listed, upload.byteSize);
  return json({ signed_id: params.signed_id });
});

// destroy: the parts thrown away.
export const abortMultipartUpload = unprocessable(async (c, params) => {
  const upload = await findUpload(c, params);
  await abortUpload(c.env, upload.key, upload.id);
  return new Response(null, { status: 204 });
});

function unprocessable(handle: (c: Context<SignedIn>, params: ParamHash) => Promise<Response>) {
  return async (c: Context<SignedIn>) => {
    const params = await railsParams(c);
    try {
      return await handle(c, params);
    } catch (error) {
      if (error instanceof Unprocessable || error instanceof MultipartError) return json({ error: error.message }, 422);
      throw error;
    }
  };
}

// MultipartDirectUpload.find: the signed blob, which must exist, and the upload id storage gave.
async function findUpload(c: Context<SignedIn>, params: ParamHash) {
  const signed = required(params, "signed_id");
  const uploadId = castText(scalarParam(required(params, "upload_id")))!;
  const id = typeof signed === "string" ? await verifiedBlobId(c.env, signed) : null;
  if (id === null) throw new Unprocessable("invalid signed blob ID");
  const blob = await c.env.DB.prepare(`SELECT "key", "byte_size" FROM "active_storage_blobs" WHERE "id" = ?`)
    .bind(id)
    .first<{ key: string; byte_size: number }>();
  if (!blob) throw new RailsCrash("Couldn't find ActiveStorage::Blob", 404);
  return { key: blob.key, byteSize: blob.byte_size, id: uploadId };
}
