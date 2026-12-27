import type { Context } from "hono";
import { literal } from "../db/literal";
import { albumListing, albumWithTracks, fullAlbums } from "../rest/albums";
import { albumSummaries, artistListing, fullArtist } from "../rest/artists";
import type { SignedIn } from "../rest/authentication";
import { favorables } from "../rest/favorites";
import { firstRows } from "../rest/listing";
import { entriesWithTracks, playlistListing } from "../rest/playlists";
import type { Params } from "../rest/request-params";
import { searchResults } from "../rest/search";
import {
  albumSearchResult,
  artistSummary,
  favoriteView,
  playlistFull,
  trackEmbedded,
  type AlbumRow,
  type ArtistRow,
  type FavoriteRow,
  type PlaylistRow,
  type PlaylistTrackRow,
  type TrackRow,
} from "../rest/serializers";
import { fullTrack, trackListing, trackRefs } from "../rest/tracks";
import { jsonResult } from "./protocol";
import { RecordNotFound } from "./tool-errors";

type Args = Record<string, unknown>;

// The tool's arguments as the REST params they share, blanks left out.
export const paramsOf = (args: Args, names: string[]): Params =>
  new Map(
    names.flatMap((name) => {
      const value = args[name];
      if (value === undefined || value === null) return [];
      return [[name, Array.isArray(value) ? value.join(",") : String(value)]];
    }),
  );

const clamp = (value: unknown, fallback: number, max: number) =>
  Math.min(Math.max(typeof value === "number" ? Math.trunc(value) : fallback, 1), max);

// user.<table>.find(id)
export async function owned<Row>(c: Context<SignedIn>, table: string, id: unknown): Promise<Row> {
  const row = await c.env.DB.prepare(
    `SELECT "${table}".* FROM "${table}" WHERE "${table}"."user_id" = ${literal(c.get("user").id)} AND "${table}"."id" = ${literal(Number(id))} LIMIT 1`,
  ).first<Row>();
  if (!row) throw new RecordNotFound();
  return row;
}

export const readTools = (c: Context<SignedIn>) => {
  const db = c.env.DB;
  const user = c.get("user").id;
  return {
    search: async (args: Args) => {
      const params = paramsOf({ ...args, q: args.query, favorites_only: args.favorites_only ? "1" : undefined }, [
        "q",
        "types",
        "limit",
        "genre",
        "year_from",
        "year_to",
        "favorites_only",
        "category",
        "tags",
      ]);
      return jsonResult(await searchResults(c, params));
    },

    list_artists: async (args: Args) => {
      const params = paramsOf(args, ["q", "category", "sort", "direction"]);
      const artists = await firstRows<ArtistRow>(db, params, artistListing(user, params), clamp(args.limit, 100, 200));
      return jsonResult({ artists: artists.map(artistSummary), count: artists.length });
    },

    get_artist: async (args: Args) => {
      const artist = await owned<ArtistRow>(c, "artists", args.artist_id);
      const { results: albums } = await db
        .prepare(
          `SELECT "albums".* FROM "albums" WHERE "albums"."artist_id" = ${literal(artist.id)} ORDER BY "albums"."year" DESC, "albums"."title" ASC`,
        )
        .all<AlbumRow>();
      return jsonResult({ ...(await fullArtist(db, artist)), albums: await albumSummaries(c, albums) });
    },

    list_albums: async (args: Args) => {
      const params = paramsOf(args, ["q", "artist_id", "sort", "direction"]);
      const albums = await firstRows<AlbumRow>(db, params, albumListing(user, params), clamp(args.limit, 100, 200));
      const full = await fullAlbums(c, albums);
      return jsonResult({
        albums: albums.map((album, at) => albumSearchResult(album, full[at]!.artist)),
        count: albums.length,
      });
    },

    get_album: async (args: Args) =>
      jsonResult(await albumWithTracks(c, await owned<AlbumRow>(c, "albums", args.album_id))),

    list_tracks: async (args: Args) => {
      const params = paramsOf(args, ["q", "album_id", "artist_id", "genre", "sort", "direction"]);
      const tracks = await firstRows<TrackRow>(db, params, trackListing(user, params), clamp(args.limit, 50, 100));
      const refsOf = await trackRefs(db, tracks);
      return jsonResult({ tracks: tracks.map((track) => trackEmbedded(track, refsOf(track))), count: tracks.length });
    },

    get_track: async (args: Args) => jsonResult(await fullTrack(db, await owned<TrackRow>(c, "tracks", args.track_id))),

    list_playlists: async (args: Args) => {
      const params = paramsOf(args, ["q", "sort", "direction"]);
      const playlists = await firstRows<PlaylistRow>(
        db,
        params,
        playlistListing(user, params),
        clamp(args.limit, 100, 200),
      );
      return jsonResult({ playlists: playlists.map(playlistFull), count: playlists.length });
    },

    get_playlist: async (args: Args) =>
      jsonResult(await playlistPayload(db, await owned(c, "playlists", args.playlist_id), args)),

    list_favorites: async (args: Args) => {
      const type = typeof args.type === "string" ? `AND "favorites"."favorable_type" = ${literal(args.type)} ` : "";
      const { results: favorites } = await db
        .prepare(
          `SELECT "favorites".* FROM "favorites" WHERE "favorites"."user_id" = ${literal(user)} ${type}ORDER BY "favorites"."created_at" DESC LIMIT ${clamp(args.limit, 100, 200)}`,
        )
        .all<FavoriteRow>();
      const favorableOf = await favorables(db, favorites);
      return jsonResult({
        favorites: favorites.map((row) => favoriteView(row, favorableOf(row))),
        count: favorites.length,
      });
    },
  };
};

// GetPlaylist: the playlist, its total duration and its entries by position, every one unless a page is
// asked for. compact gives flat rows.
async function playlistPayload(db: D1Database, playlist: PlaylistRow, args: Args) {
  const inPlaylist = `"playlist_tracks"."playlist_id" = ${literal(playlist.id)}`;
  const totalDuration = await db
    .prepare(
      `SELECT SUM("tracks"."duration") AS total FROM "tracks" INNER JOIN "playlist_tracks" ON "tracks"."id" = "playlist_tracks"."track_id" WHERE ${inPlaylist}`,
    )
    .first<number | null>("total");
  const paged = args.page !== undefined || args.per_page !== undefined;
  const page = typeof args.page === "number" ? args.page : 1;
  const perPage = typeof args.per_page === "number" ? args.per_page : 50;
  const { results: entries } = await db
    .prepare(
      `SELECT "playlist_tracks".* FROM "playlist_tracks" WHERE ${inPlaylist} ORDER BY "playlist_tracks"."position" ASC${paged ? ` LIMIT ${perPage} OFFSET ${(page - 1) * perPage}` : ""}`,
    )
    .all<PlaylistTrackRow>();
  const tracks = args.compact === true ? await compactRows(db, entries) : await entriesWithTracks(db, entries);
  const payload = { ...playlistFull(playlist), total_duration: totalDuration ?? 0, tracks };
  if (!paged) return payload;
  const total = (await db
    .prepare(`SELECT COUNT(*) AS n FROM "playlist_tracks" WHERE ${inPlaylist}`)
    .first<number>("n"))!;
  return {
    ...payload,
    pagination: { page, per_page: perPage, total_pages: Math.ceil(total / perPage), total_count: total },
  };
}

// PlaylistTrackSerializer view :compact.
async function compactRows(db: D1Database, entries: PlaylistTrackRow[]) {
  const ids = [...new Set(entries.map((entry) => entry.track_id))];
  const { results: tracks } = await db
    .prepare(`SELECT "tracks".* FROM "tracks" WHERE "tracks"."id" IN (${ids.map(literal).join(", ") || "NULL"})`)
    .all<TrackRow>();
  const refsOf = await trackRefs(db, tracks);
  const trackOf = new Map(tracks.map((track) => [track.id, track]));
  return entries.map((entry) => {
    const track = trackOf.get(entry.track_id)!;
    return {
      artist: refsOf(track).artist.name,
      duration: typeof track.duration === "number" ? track.duration : null,
      playlist_track_id: entry.id,
      position: entry.position,
      title: track.title,
      track_id: entry.track_id,
    };
  });
}
