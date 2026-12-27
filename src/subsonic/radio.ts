import { literal } from "../db/literal";
import { ok } from "./envelope";
import type { Request } from "./methods";
import type { XmlHash } from "./xml";

// radio_controller.rb: the user's radio streams (not their YouTube ones), in the order of Rails'
// unordered statement. Nothing is compacted, so a stream with no URL answers null.
export async function getInternetRadioStations({ db, user }: Request): Promise<XmlHash> {
  const streams = await db
    .prepare(
      `SELECT "external_streams".* FROM "external_streams" WHERE "external_streams"."user_id" = ${literal(user.id)}
       AND "external_streams"."source_type" = 'stream'`,
    )
    .all<{ id: number; name: string; stream_url: string | null; original_url: string | null }>();
  const stations = streams.results.map((stream) => ({
    id: `stream-${stream.id}`,
    name: stream.name,
    streamUrl: stream.stream_url,
    homePageUrl: stream.original_url ?? "",
  }));
  return ok({ internetRadioStations: { internetRadioStation: stations } });
}
