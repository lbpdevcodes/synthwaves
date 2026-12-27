// YoutubeMusicFiling and YoutubePodcastFiling: each video of a YouTube playlist as a track, found by its
// video id or made with its artist and album. Rails saves the artist, the album and the track one by one,
// so a video that fails keeps the ones before it. Here the new videos go in D1 batches of CHUNK, since a
// batch is one query toward D1's 1,000 a request and the copy holds a 1,323-video playlist. Each video's
// artist and album rows go in only where none exists yet. When a batch fails, its videos go again one
// batch each, so the ones before the failure stay filed, as in Rails.
//
// - Music finds the artist as Artist.find_or_create_named! does (LOWER(name), so an artist named with a
//   capital beyond ASCII is "taken", and the import crashes with 422 as RecordInvalid does), files the
//   track under that artist's album (YoutubeTrackAttribution's, else "Singles"), and numbers it only for
//   a full-album rip. A video it has filed before is returned untouched.
// - A podcast's artist is the channel, by its exact name, and the playlist is its one album. The artist an
//   episode names is made even for an episode filed before, as Rails makes it before looking.
// - The album of a full-album rip or a podcast adopts the playlist: its URL when it has none, and the
//   playlist's thumbnail as its cover when it has none. A thumbnail that can't be fetched is skipped.
//
// Rails also queues MusicBrainz enrichment for each new track; the Worker runs it manually or on its fallback cron.
import type { Context } from "hono";
import { literal } from "../db/literal";
import { railsTimestamp } from "../lib/rails-time";
import { blank, downcase } from "../lib/ruby";
import { storedFloat } from "../rest/active-model";
import type { SignedIn } from "../rest/authentication";
import { RailsCrash } from "../rest/rails-params";
import { reindexTracks } from "../rest/search-index";
import { putObject } from "../storage/bucket";
import { attachBlob, newBlob } from "../storage/uploads";
import type { PlaylistInfo } from "./api";
import { attribute, enrich } from "./parsers";
import { queueEnrichment } from "../work/queue";

export interface ImportItem {
  videoId: string;
  title: string | null;
  position: number | null;
  duration: number | null;
  channelName: string | null;
  description: string | null;
}

export type Category = "music" | "podcast";

// Videos filed per D1 batch: about 400 statements.
const CHUNK = 100;

// A video queued for filing: its track's place in the pending batch, then its id once the batch runs.
interface Slot {
  at: number;
  id: number | null;
}

interface NewTrack {
  title: string;
  artistSql: string;
  albumSql: string;
  releaseYear: number | null;
  trackNumber: number | null;
}

// Files each item in order and answers the track ids, one per item.
export async function fileItems(
  c: Context<SignedIn>,
  category: Category,
  url: string,
  playlist: PlaylistInfo,
  items: ImportItem[],
): Promise<number[]> {
  const filing = new Filing(c, url, playlist);
  const known = await filedVideos(c, items);
  const filed = new Map<string, number | Slot>(known);
  const ids: (number | Slot)[] = [];
  for (const item of items) {
    const before = category === "podcast" ? filing.podcastArtist(item) : null;
    const id = filed.get(item.videoId) ?? (await filing.file(item, before));
    if (before && filed.has(item.videoId)) filing.queue(before.statements);
    filed.set(item.videoId, id);
    ids.push(id);
    if (filing.queuedVideos >= CHUNK) await filing.flush();
  }
  await filing.flush();
  return ids.map((id) => (typeof id === "number" ? id : id.id!));
}

// The user's tracks for these videos, by video id: the first one when a video was filed twice.
async function filedVideos(c: Context<SignedIn>, items: ImportItem[]): Promise<Map<string, number>> {
  const found = new Map<string, number>();
  const videoIds = [...new Set(items.map((item) => item.videoId))];
  for (let start = 0; start < videoIds.length; start += 300) {
    const { results } = await c.env.DB.prepare(
      `SELECT min("id") AS "id", "youtube_video_id" FROM "tracks" WHERE "user_id" = ${literal(c.get("user").id)}
       AND "youtube_video_id" IN (${videoIds
         .slice(start, start + 300)
         .map(literal)
         .join(", ")}) GROUP BY "youtube_video_id"`,
    ).all<{ id: number; youtube_video_id: string }>();
    for (const row of results) found.set(row.youtube_video_id, row.id);
  }
  return found;
}

class Filing {
  private readonly c: Context<SignedIn>;
  private readonly url: string;
  private readonly playlist: PlaylistInfo;
  private readonly db: D1Database;
  private readonly user: string;
  private readonly covered = new Map<string, boolean>();
  private readonly madeArtists = new Set<string>();
  // What is queued: each video's statements as a group, in order.
  private readonly groups: D1PreparedStatement[][] = [];
  private queuedStatements = 0;
  private readonly slots: Slot[] = [];

  constructor(c: Context<SignedIn>, url: string, playlist: PlaylistInfo) {
    this.c = c;
    this.url = url;
    this.playlist = playlist;
    this.db = c.env.DB;
    this.user = literal(c.get("user").id);
  }

  // YoutubePodcastFiling#artist_for, which runs for every episode: the statement that makes the artist an
  // episode names, once a request, and that artist's id.
  podcastArtist(item: ImportItem): { artistSql: string; title: string; statements: D1PreparedStatement[] } {
    const enriched = enrich({
      title: item.title,
      channelName: this.playlist.channelName,
      playlistTitle: this.playlist.title,
    });
    const name = enriched.source === "channel" ? this.channelName() : enriched.artist;
    const first = !this.madeArtists.has(name);
    this.madeArtists.add(name);
    return {
      artistSql: this.exactArtistSql(name),
      title: enriched.title,
      statements: first ? [this.makeExactArtist(name)] : [],
    };
  }

  // Queues the video's statements, and answers its slot, whose id the next flush fills in.
  async file(item: ImportItem, podcast: ReturnType<Filing["podcastArtist"]> | null): Promise<Slot> {
    const now = railsTimestamp(new Date());
    const statements: D1PreparedStatement[] = [];
    let track: NewTrack;
    if (podcast) {
      const channelSql = this.exactArtistSql(this.channelName());
      statements.push(...podcast.statements, this.makeExactArtist(this.channelName()));
      const albumSql = this.album(statements, this.playlist.title ?? "", channelSql, now);
      await this.adopt(statements, albumSql, now);
      track = {
        title: podcast.title,
        artistSql: podcast.artistSql,
        albumSql,
        releaseYear: null,
        trackNumber: numbered(item),
      };
    } else {
      track = await this.musicTrack(item, statements, now);
    }
    if (blank(track.title)) {
      this.queue(statements);
      await this.flush();
      throw new RailsCrash("Validation failed: Title can't be blank", 422);
    }
    const slot: Slot = { at: this.queuedStatements + statements.length, id: null };
    statements.push(
      this.insertTrack(item, track, now),
      reindexTracks(this.db, `"tracks"."id" = (SELECT max("id") FROM "tracks")`),
      queueEnrichment(this.db, `(SELECT max("id") FROM "tracks")`),
    );
    this.queue(statements);
    this.slots.push(slot);
    return slot;
  }

  get queuedVideos(): number {
    return this.slots.length;
  }

  queue(statements: D1PreparedStatement[]): void {
    if (!statements.length) return;
    this.groups.push(statements);
    this.queuedStatements += statements.length;
  }

  // Runs what is queued as one batch, and gives each queued video its track's id. A batch that fails
  // goes again a video at a time, up to the one that fails, whose error goes out.
  async flush(): Promise<void> {
    const groups = this.groups.splice(0);
    const slots = this.slots.splice(0);
    this.queuedStatements = 0;
    let results: D1Result[];
    try {
      results = await this.run(groups.flat());
    } catch (error) {
      for (const group of groups) await this.run(group);
      throw error;
    }
    for (const slot of slots) slot.id = (results[slot.at]!.results[0] as { id: number }).id;
  }

  private async musicTrack(item: ImportItem, statements: D1PreparedStatement[], now: string): Promise<NewTrack> {
    const credit = attribute(
      {
        title: item.title,
        description: item.description,
        channelName: item.channelName,
        playlistTitle: this.playlist.title,
      },
      new Date().getUTCFullYear(),
    );
    const lower = literal(downcase(credit.artist));
    const artistSql = `(SELECT "id" FROM "artists" WHERE "user_id" = ${this.user} AND LOWER(name) = ${lower} ORDER BY "id" LIMIT 1)`;
    statements.push(
      this.db
        .prepare(
          `INSERT INTO "artists" ("name", "created_at", "updated_at", "category", "user_id") SELECT ?, ?, ?, 'music', ${this.user}
           WHERE NOT EXISTS (SELECT 1 FROM "artists" WHERE "user_id" = ${this.user} AND LOWER(name) = ${lower})`,
        )
        .bind(credit.artist, now, now),
    );
    const fullAlbum = credit.tier === "playlist";
    const albumSql = this.album(statements, credit.album ?? "Singles", artistSql, now);
    if (fullAlbum) await this.adopt(statements, albumSql, now);
    return {
      title: credit.title,
      artistSql,
      albumSql,
      releaseYear: credit.year,
      trackNumber: fullAlbum ? numbered(item) : null,
    };
  }

  // user.albums.find_or_create_by!(title:, artist:): the statement that makes it, and its id.
  private album(statements: D1PreparedStatement[], title: string, artistSql: string, now: string): string {
    const where = `"user_id" = ${this.user} AND "title" = ${literal(title)} AND "artist_id" = ${artistSql}`;
    statements.push(
      this.db
        .prepare(
          `INSERT INTO "albums" ("title", "artist_id", "created_at", "updated_at", "user_id") SELECT ?, ${artistSql}, ?, ?, ${this.user}
           WHERE NOT EXISTS (SELECT 1 FROM "albums" WHERE ${where})`,
        )
        .bind(title, now, now),
    );
    return `(SELECT "id" FROM "albums" WHERE ${where} LIMIT 1)`;
  }

  // YoutubePlaylistAdoption#adopt_playlist: the URL when the album has none, then the thumbnail as its
  // cover when it has none, which touches the album.
  private async adopt(statements: D1PreparedStatement[], albumSql: string, now: string) {
    statements.push(
      this.db
        .prepare(
          `UPDATE "albums" SET "youtube_playlist_url" = ?, "updated_at" = ? WHERE "id" = ${albumSql}
           AND ("youtube_playlist_url" IS NULL OR trim("youtube_playlist_url") = '')`,
        )
        .bind(this.url, now),
    );
    const thumbnail = this.playlist.thumbnailUrl;
    if (thumbnail === null || blank(thumbnail) || (await this.hasCover(albumSql))) return;
    const cover = await fetchThumbnail(thumbnail);
    if (!cover) return;
    const blob = newBlob(cover.file, cover.bytes, cover.declared);
    await putObject(this.c.env, blob.key, cover.bytes, blob.content_type, blob.checksum);
    statements.push(
      ...attachBlob(this.db, blob, { type: "Album", idSql: albumSql, name: "cover_image" }, now),
      this.db.prepare(`UPDATE "albums" SET "updated_at" = ? WHERE "id" = ${albumSql}`).bind(now),
    );
    this.covered.set(albumSql, true);
  }

  private async hasCover(albumSql: string): Promise<boolean> {
    if (!this.covered.has(albumSql)) {
      const found = await this.db
        .prepare(
          `SELECT 1 AS "one" FROM "active_storage_attachments" WHERE "record_type" = 'Album' AND "name" = 'cover_image'
           AND "record_id" = ${albumSql} LIMIT 1`,
        )
        .first();
      this.covered.set(albumSql, found !== null);
    }
    return this.covered.get(albumSql)!;
  }

  private insertTrack(item: ImportItem, track: NewTrack, now: string): D1PreparedStatement {
    return this.db
      .prepare(
        `INSERT INTO "tracks" ("title", "album_id", "artist_id", "track_number", "duration", "created_at", "updated_at",
         "youtube_video_id", "user_id", "release_year") VALUES (?, ${track.albumSql}, ${track.artistSql}, ?, ?, ?, ?, ?, ${this.user}, ?) RETURNING "id"`,
      )
      .bind(track.title, track.trackNumber, storedFloat(item.duration), now, now, item.videoId, track.releaseYear);
  }

  // The podcast's own artist: the channel, by its exact name, or "Unknown Artist" when YouTube gives none.
  private channelName(): string {
    return this.playlist.channelName ?? "Unknown Artist";
  }

  private exactArtistSql(name: string): string {
    return `(SELECT "id" FROM "artists" WHERE "user_id" = ${this.user} AND "name" = ${literal(name)} LIMIT 1)`;
  }

  // user.artists.find_or_create_by!(name:) { category = "podcast" }. A blank name fails as RecordInvalid.
  private makeExactArtist(name: string): D1PreparedStatement {
    if (blank(name)) throw new RailsCrash("Validation failed: Name can't be blank", 422);
    const now = railsTimestamp(new Date());
    return this.db
      .prepare(
        `INSERT INTO "artists" ("name", "created_at", "updated_at", "category", "user_id") SELECT ?, ?, ?, 'podcast', ${this.user}
         WHERE NOT EXISTS (SELECT 1 FROM "artists" WHERE "user_id" = ${this.user} AND "name" = ?)`,
      )
      .bind(name, now, now, name);
  }

  // One batch, all or nothing. A music artist whose name is taken under another case breaks the unique
  // index, which Rails' uniqueness validation reports as RecordInvalid.
  private async run(statements: D1PreparedStatement[]): Promise<D1Result[]> {
    if (!statements.length) return [];
    try {
      return await this.db.batch(statements);
    } catch (error) {
      if (String(error).includes("UNIQUE constraint failed: artists"))
        throw new RailsCrash("Validation failed: Name has already been taken", 422);
      throw error;
    }
  }
}

// The track number a playlist position gives; Rails' nil + 1 is a crash.
function numbered(item: ImportItem): number {
  if (item.position === null) throw new RailsCrash("undefined method '+' for nil");
  return item.position + 1;
}

// ThumbnailAttachable#attach_thumbnail's download: the picture and the type its server declares, named
// cover.png, cover.webp or cover.jpg by that type. A failed request gives nothing.
async function fetchThumbnail(url: string) {
  let response: Response;
  try {
    response = await fetch(url);
  } catch {
    return null;
  }
  if (!response.ok) return null;
  const declared = (response.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase() || null;
  const extension = declared === "image/png" ? "png" : declared === "image/webp" ? "webp" : "jpg";
  const bytes = new Uint8Array(await response.arrayBuffer());
  return { file: new File([bytes], `cover.${extension}`, { type: declared ?? "" }), bytes, declared };
}
