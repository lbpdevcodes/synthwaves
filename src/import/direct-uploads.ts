import type { Context } from "hono";
import { railsTimestamp } from "../lib/rails-time";
import { blank } from "../lib/ruby";
import { signedBlobId } from "../storage/blob-redirect";
import { uploadUrl } from "../storage/files";
import { LARGEST_REQUEST } from "../storage/multipart";
import { newKey } from "../storage/uploads";
import { castInteger, castText } from "../rest/active-model";
import type { SignedIn } from "../rest/authentication";
import { present, RailsCrash, railsParams, scalarParam, type ParamHash, type ParamValue } from "../rest/rails-params";
import { json } from "../rest/respond";
import { text } from "../rest/track-uploads";

// A request the import API answers 422 with its message: a validation (RecordInvalid), a missing param
// (ParameterMissing), or what storage refused.
export class Unprocessable extends Error {}

export interface DirectBlob {
  key: string;
  filename: string;
  byteSize: number;
  checksum: string;
  contentType: string;
}

// API::Import::DirectUploadsController#create: a blob for a file, and an hour-long link to PUT it to. A checksum with an algorithm ("sha256:…") isn't taken; the clients send
// MD5.
export async function createDirectUpload(c: Context<SignedIn>): Promise<Response> {
  const params = await railsParams(c);
  let blob: DirectBlob;
  try {
    blob = directBlob(params);
    if (blob.byteSize > LARGEST_REQUEST) throw new Unprocessable("a file over 100 MB has to be sent in parts");
  } catch (error) {
    if (error instanceof Unprocessable) return json({ error: error.message }, 422);
    throw error;
  }
  const id = await insertBlob(c.env.DB, blob);
  const url = await uploadUrl(c.env, new URL(c.req.url).origin, blob);
  return json(
    {
      signed_id: await signedBlobId(c.env, id),
      direct_upload: { url, headers: { "Content-Type": blob.contentType, "Content-MD5": blob.checksum } },
    },
    201,
  );
}

// ActiveStorage::Blob.create_before_direct_upload!, up to the insert: the validations first (a blank
// checksum is RecordInvalid), then a column the table needs (a file name, a size) is a 500.
export function directBlob(params: ParamHash): DirectBlob {
  const checksum = castText(scalarParam(params.checksum));
  if (checksum === null || blank(checksum)) throw new Unprocessable("Validation failed: Checksum can't be blank");
  const filename = castText(scalarParam(params.filename));
  const byteSize = castInteger(scalarParam(params.byte_size));
  if (filename === null || byteSize === null) throw new RailsCrash("NOT NULL constraint failed");
  return { key: newKey(), filename, byteSize, checksum, contentType: text(params.content_type) ?? "video/mp4" };
}

export async function insertBlob(db: D1Database, blob: DirectBlob): Promise<number> {
  return (await db
    .prepare(
      `INSERT INTO "active_storage_blobs" ("key", "filename", "content_type", "metadata", "service_name", "byte_size", "checksum", "created_at") VALUES (?, ?, ?, NULL, 'linode', ?, ?, ?) RETURNING "id"`,
    )
    .bind(blob.key, blob.filename, blob.contentType, blob.byteSize, blob.checksum, railsTimestamp(new Date()))
    .first<number>("id"))!;
}

// params.require(key): a value that is present, or false; anything else is ParameterMissing.
export function required(params: ParamHash, key: string): ParamValue {
  const value = Object.hasOwn(params, key) ? params[key] : undefined;
  if (value === false || present(value)) return value!;
  throw new Unprocessable(`param is missing or the value is empty or invalid: ${key}`);
}
