// Which albums a Subsonic album list holds, and in what order, using the statements Rails runs
// (lists_controller.rb, captured from its log), so SQLite breaks ties as it does for Rails.
import { idLiterals } from "../db/id-list";
import { literal } from "../db/literal";

const AUDIO_FILE = `INNER JOIN "active_storage_attachments" ON "active_storage_attachments"."record_type" = 'Track'
  AND "active_storage_attachments"."name" = 'audio_file' AND "active_storage_attachments"."record_id" = "tracks"."id"`;

// What Rails eager-loads FROM for each kind of list.
const FROM = {
  // with_streamable_tracks, then includes(:artist, :tracks)
  listable: `FROM "albums" INNER JOIN "tracks" ON "tracks"."album_id" = "albums"."id" ${AUDIO_FILE}
    LEFT OUTER JOIN "artists" ON "artists"."id" = "albums"."artist_id"`,
  // the same, with joins(:artist) to order by its name
  listableByArtist: `FROM "albums" INNER JOIN "artists" ON "artists"."id" = "albums"."artist_id"
    INNER JOIN "tracks" ON "tracks"."album_id" = "albums"."id" ${AUDIO_FILE}`,
  // includeEmpty=true with joins(:artist): every album, its tracks left-joined
  everyByArtist: `FROM "albums" INNER JOIN "artists" ON "artists"."id" = "albums"."artist_id"
    LEFT OUTER JOIN "tracks" ON "tracks"."album_id" = "albums"."id"`,
};

export interface ListShape {
  byArtist: boolean; // joins(:artist), to order by its name
  filter: string; // more conditions after user_id, each starting with AND, values as literal()s
  orderBy: string;
}

export interface Page {
  userId: number;
  size: number;
  offset: number;
  includeEmpty: boolean;
}

export function albumListIds(db: D1Database, shape: ListShape, page: Page): Promise<number[]> {
  if (!page.includeEmpty)
    return eagerPage(db, shape, page, shape.byArtist ? FROM.listableByArtist : FROM.listable, "DISTINCT");
  if (shape.byArtist) return eagerPage(db, shape, page, FROM.everyByArtist, "");
  return preloadPage(db, shape, page);
}

// Rails pages an eager load in two steps: the distinct ids of one page, then the rows of those
// ids under the same ORDER BY. Albums come in the order they first appear in the second.
async function eagerPage(db: D1Database, shape: ListShape, page: Page, from: string, distinct: string) {
  const where = `WHERE "albums"."user_id" = ${literal(page.userId)} ${shape.filter}`;
  const ids = (
    await db.prepare(`SELECT DISTINCT "albums"."id" ${from} ${where} ${shape.orderBy} ${limit(page)}`).raw<[number]>()
  ).map(([id]) => id);
  if (ids.length === 0) return [];

  const rows = await db
    .prepare(
      `SELECT ${distinct} "albums".*, "artists".*, "tracks".* ${from} ${where} AND "albums"."id" IN (${idLiterals(ids)}) ${shape.orderBy}`,
    )
    .raw<[number, ...unknown[]]>();
  return [...new Set(rows.map(([id]) => id))];
}

// Without a join, includes preloads: one plain query of the albums.
async function preloadPage(db: D1Database, shape: ListShape, page: Page) {
  const rows = await db
    .prepare(
      `SELECT "albums".* FROM "albums" WHERE "albums"."user_id" = ${literal(page.userId)} ${shape.filter} ${shape.orderBy} ${limit(page)}`,
    )
    .raw<[number, ...unknown[]]>();
  return rows.map(([id]) => id);
}

// Rails writes LIMIT and OFFSET as literals too; an offset of 0 is left out, as search3 sends it.
const limit = (page: Page) => `LIMIT ${literal(page.size)}${page.offset ? ` OFFSET ${literal(page.offset)}` : ""}`;
