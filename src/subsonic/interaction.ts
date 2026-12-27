// interaction_controller.rb's writes: star and unstar a song (id), album (albumId) or artist (artistId),
// and scrobble a play. Rails reads each list as params[:key], so a key repeated without brackets is its
// last value alone; key[] is every value.
import { railsTimestamp } from "../lib/rails-time";
import { integerForWhere, toI } from "../lib/ruby";
import { ok, SubsonicError } from "./envelope";
import type { Request } from "./methods";
import type { XmlHash } from "./xml";

const STARRABLE = [
  ["id", "Track", "tracks"],
  ["albumId", "Album", "albums"],
  ["artistId", "Artist", "artists"],
] as const;

// Each of the user's own records named becomes a favorite, unless it is one; an id naming nothing of
// theirs is passed over.
export async function star({ db, user, params }: Request): Promise<XmlHash> {
  const now = railsTimestamp(new Date());
  for (const [key, type, table] of STARRABLE)
    for (const raw of params.list(key) ?? []) {
      const record = await db
        .prepare(`SELECT "id" FROM "${table}" WHERE "user_id" = ? AND "id" = ? LIMIT 1`)
        .bind(user.id, integerForWhere(raw))
        .first<number>("id");
      if (record === null) continue;
      await db
        .prepare(
          `INSERT INTO "favorites" ("user_id", "favorable_type", "favorable_id", "created_at", "updated_at")
           SELECT ?1, ?2, ?3, ?4, ?4 WHERE NOT EXISTS (SELECT 1 FROM "favorites" WHERE "user_id" = ?1
           AND "favorable_type" = ?2 AND "favorable_id" = ?3)`,
        )
        .bind(user.id, type, record, now)
        .run();
    }
  return ok();
}

export async function unstar({ db, user, params }: Request): Promise<XmlHash> {
  const deletes = STARRABLE.flatMap(([key, type]) =>
    (params.list(key) ?? []).map((raw) =>
      db
        .prepare(`DELETE FROM "favorites" WHERE "user_id" = ? AND "favorable_type" = ? AND "favorable_id" = ?`)
        .bind(user.id, type, integerForWhere(raw)),
    ),
  );
  if (deletes.length) await db.batch(deletes);
  return ok();
}

// ActiveModel::Type::Boolean's false values. A blank value casts to nil, which is false too.
const FALSE_VALUES = new Set(["", "0", "f", "F", "false", "FALSE", "off", "OFF"]);

// A play of the user's song, at time (milliseconds since the epoch) or now; submission=false is a
// "now playing" notice and records nothing.
export async function scrobble({ db, user, params }: Request): Promise<XmlHash> {
  const track = await db
    .prepare(`SELECT "id" FROM "tracks" WHERE "user_id" = ? AND "id" = ? LIMIT 1`)
    .bind(user.id, integerForWhere(params.get("id") ?? ""))
    .first<number>("id");
  if (track === null) throw new SubsonicError(70, "Song not found");
  const submission = params.get("submission");
  if (submission !== undefined && FALSE_VALUES.has(submission)) return ok();
  const now = new Date();
  const time = params.present("time");
  const playedAt = railsTimestamp(time === undefined ? now : new Date(toI(time)));
  await db
    .prepare(
      `INSERT INTO "play_histories" ("user_id", "track_id", "played_at", "created_at", "updated_at") VALUES (?, ?, ?, ?, ?)`,
    )
    .bind(user.id, track, playedAt, railsTimestamp(now), railsTimestamp(now))
    .run();
  return ok();
}
