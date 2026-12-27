import type { Context } from "hono";
import { idLiterals } from "../db/id-list";
import { literal } from "../db/literal";
import { railsTimestamp } from "../lib/rails-time";
import type { SignedIn } from "./authentication";
import { pageOf } from "./listing";
import { Page } from "./pagination";
import { findOwned } from "./records";
import { allParams } from "./request-params";
import { json } from "./respond";
import { playHistoryView, type PlayHistoryRow, type TrackRow } from "./serializers";
import { trackRefs } from "./tracks";

// PlayHistoriesController#index: the user's plays, latest first, each with its track.
export async function listPlayHistories(c: Context<SignedIn>): Promise<Response> {
  const db = c.env.DB;
  const { rows: plays, pagination } = await pageOf<PlayHistoryRow>(db, new Page(await allParams(c)), {
    table: "play_histories",
    where: [`"play_histories"."user_id" = ${literal(c.get("user").id)}`],
    order: `ORDER BY "play_histories"."played_at" DESC`,
  });

  const { results: tracks } = await db
    .prepare(
      `SELECT "tracks".* FROM "tracks" WHERE "tracks"."id" IN (${idLiterals([...new Set(plays.map((play) => play.track_id))])})`,
    )
    .all<TrackRow>();
  const refsOf = await trackRefs(db, tracks);
  const trackOf = new Map(tracks.map((track) => [track.id, track]));
  return json({
    play_histories: plays.map((play) => {
      const track = trackOf.get(play.track_id)!;
      return playHistoryView(play, track, refsOf(track));
    }),
    pagination,
  });
}

// PlayHistoriesController#create: a play of one of the user's tracks, now.
export async function createPlayHistory(c: Context<SignedIn>): Promise<Response> {
  const db = c.env.DB;
  const track = await findOwned<TrackRow>(c, "tracks", (await allParams(c)).get("track_id"));
  if (!track) return json({ error: "Track not found" }, 404);

  const now = railsTimestamp(new Date());
  const id = await db
    .prepare(
      `INSERT INTO "play_histories" ("user_id", "track_id", "played_at", "created_at", "updated_at") VALUES (?, ?, ?, ?, ?) RETURNING "id"`,
    )
    .bind(c.get("user").id, track.id, now, now, now)
    .first<number>("id");
  const refsOf = await trackRefs(db, [track]);
  return json(playHistoryView({ id: id!, track_id: track.id, played_at: now }, track, refsOf(track)), 201);
}
