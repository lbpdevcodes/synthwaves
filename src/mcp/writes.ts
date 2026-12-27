import type { Context } from "hono";
import { literal } from "../db/literal";
import { railsTimestamp } from "../lib/rails-time";
import { presence } from "../lib/ruby";
import type { SignedIn } from "../rest/authentication";
import { addTracks, tracksNamed } from "../rest/playlist-entries";
import { playlistFull, type AlbumRow, type ArtistRow, type PlaylistRow, type TrackRow } from "../rest/serializers";
import { fullTrack } from "../rest/tracks";
import { EXTENSION, formatOf, resolveArtistAlbum, saveTrack } from "../rest/track-uploads";
import { putObject } from "../storage/bucket";
import { contentType } from "../storage/marcel";
import { attachBlob, newBlob } from "../storage/uploads";
import { errorResult, jsonResult } from "./protocol";
import { owned } from "./reads";
import { restClient } from "./rest-client";
import { bulkLimitError, RecordNotFound, Refusal } from "./tool-errors";

type Args = Record<string, unknown>;

interface RetaggedTrack {
  id: number;
  title: string;
  artist: { name: string };
  album: { title: string };
  release_year: number | null;
}

const given = (value: unknown) => value !== undefined && value !== null;
const present = (list: unknown) => Array.isArray(list) && list.length > 0;
const compact = (hash: Record<string, unknown>) => Object.fromEntries(Object.entries(hash).filter(([, v]) => given(v)));

// Each edit costs about 10 D1 queries through the REST action (506 for 50, measured in the tests),
// and an invocation may run 1,000, so the sheet is capped below Rails' 500 (the tool's description in
// gateway.json says so).
const MAX_EDITS = 50;
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
const STRICT_BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

export const writeTools = (c: Context<SignedIn>) => {
  const db = c.env.DB;
  const user = c.get("user").id;
  const rest = restClient(c);
  const count = async (sql: string) => (await db.prepare(`SELECT COUNT(*) AS n ${sql}`).first<number>("n")) ?? 0;
  const tracksCount = async (playlistId: number) =>
    (await db
      .prepare(`SELECT "playlist_tracks_count" AS n FROM "playlists" WHERE "id" = ?`)
      .bind(playlistId)
      .first<number>("n"))!;
  const playlistAnswer = async (id: number) =>
    playlistFull((await db.prepare(`SELECT * FROM "playlists" WHERE "id" = ?`).bind(id).first<PlaylistRow>())!);
  const albumTrackIds = async (albumId: number) =>
    (
      await db
        .prepare(`SELECT "id" FROM "tracks" WHERE "album_id" = ? ORDER BY "disc_number" ASC, "track_number" ASC`)
        .bind(albumId)
        .all<{ id: number }>()
    ).results.map((track) => track.id);
  const now = () => railsTimestamp(new Date());

  return {
    update_artist: async (args: Args) => {
      const changes = compact({ name: args.name, category: args.category });
      if (Object.keys(changes).length === 0) return errorResult("Name at least one of name or category.");
      return jsonResult(await rest("PATCH", `/artists/${Number(args.artist_id)}`, { artist: changes }));
    },

    merge_artists: async (args: Args) => {
      const target = await owned<ArtistRow>(c, "artists", args.target_artist_id);
      const source = await owned<ArtistRow>(c, "artists", args.source_artist_id);
      const absorbed = {
        absorbed_albums: await count(`FROM "albums" WHERE "artist_id" = ${literal(source.id)}`),
        absorbed_tracks: await count(`FROM "tracks" WHERE "artist_id" = ${literal(source.id)}`),
      };
      const artist = await rest("POST", `/artists/${target.id}/merge`, { source_artist_id: source.id });
      return jsonResult({ ...absorbed, artist });
    },

    update_album: async (args: Args) => {
      const changes = compact({ title: args.title, year: args.year, genre: args.genre, artist_name: args.artist });
      if (Object.keys(changes).length === 0) return errorResult("Name at least one of title, year, genre or artist.");
      return jsonResult(await rest("PATCH", `/albums/${Number(args.album_id)}`, { album: changes }));
    },

    merge_albums: async (args: Args) => {
      const target = await owned<AlbumRow>(c, "albums", args.target_album_id);
      const source = await owned<AlbumRow>(c, "albums", args.source_album_id);
      const absorbed = await count(`FROM "tracks" WHERE "album_id" = ${literal(source.id)}`);
      const album = await rest("POST", `/albums/${target.id}/merge`, { source_album_id: source.id });
      return jsonResult({ absorbed_tracks: absorbed, album });
    },

    update_tracks: async (args: Args) => {
      const edits = args.edits as Args[];
      if (edits.length > MAX_EDITS) {
        return errorResult(
          `Send at most ${MAX_EDITS} edits per call. Split the sheet and call again — each edit is applied on its own, so re-sending one that already landed changes nothing.`,
        );
      }
      const results = [];
      for (const edit of edits) results.push(await retag(edit));
      return jsonResult({
        updated: results.filter((result) => result.updated).length,
        failed: results.filter((result) => !result.updated).length,
        results,
      });
    },

    create_playlist: async (args: Args) => {
      const trackIds = args.track_ids as number[] | undefined;
      const tooMany = bulkLimitError(trackIds);
      if (tooMany) return tooMany;
      const playlist = await rest<{ id: number }>("POST", "/playlists", { playlist: { name: args.name } });
      const added = present(trackIds) ? await addTracks(db, playlist.id, await tracksNamed(c, trackIds!), now()) : 0;
      return jsonResult({ ...(await playlistAnswer(playlist.id)), added });
    },

    update_playlist: async (args: Args) =>
      jsonResult(await rest("PATCH", `/playlists/${Number(args.playlist_id)}`, { playlist: { name: args.name } })),

    delete_playlist: async (args: Args) => {
      const playlist = await owned<PlaylistRow>(c, "playlists", args.playlist_id);
      await rest("DELETE", `/playlists/${playlist.id}`);
      return jsonResult({ deleted: true, id: args.playlist_id, name: playlist.name });
    },

    add_tracks_to_playlist: async (args: Args) => {
      const trackIds = args.track_ids as number[] | undefined;
      if (present(trackIds) === given(args.album_id)) return errorResult("Pass exactly one of track_ids or album_id");
      const tooMany = bulkLimitError(trackIds);
      if (tooMany) return tooMany;
      const playlist = await owned<PlaylistRow>(c, "playlists", args.playlist_id);
      const ids = present(trackIds)
        ? await tracksNamed(c, trackIds!)
        : await albumTrackIds((await owned<AlbumRow>(c, "albums", args.album_id)).id);
      const added = ids.length ? await addTracks(db, playlist.id, ids, now()) : 0;
      return jsonResult({ added, tracks_count: await tracksCount(playlist.id) });
    },

    remove_playlist_track: async (args: Args) => {
      const playlist = await owned<PlaylistRow>(c, "playlists", args.playlist_id);
      await rest("DELETE", `/playlists/${playlist.id}/tracks/${Number(args.playlist_track_id)}`);
      return jsonResult({ removed: true, tracks_count: await tracksCount(playlist.id) });
    },

    remove_playlist_tracks: async (args: Args) => {
      const entryIds = args.playlist_track_ids as number[] | undefined;
      const trackIds = args.track_ids as number[] | undefined;
      if (present(entryIds) === present(trackIds))
        return errorResult("Pass exactly one of playlist_track_ids or track_ids");
      const tooMany = bulkLimitError(entryIds, trackIds);
      if (tooMany) return tooMany;
      const playlist = await owned<PlaylistRow>(c, "playlists", args.playlist_id);
      const [column, ids] = present(entryIds) ? ["id", entryIds!] : ["track_id", trackIds!];
      const inPlaylist = `"playlist_id" = ${literal(playlist.id)}`;
      const [deleted] = await db.batch([
        db.prepare(
          `DELETE FROM "playlist_tracks" WHERE ${inPlaylist} AND "${column}" IN (${ids.map(literal).join(", ")})`,
        ),
        db.prepare(
          `UPDATE "playlists" SET "playlist_tracks_count" = (SELECT COUNT(*) FROM "playlist_tracks" WHERE ${inPlaylist}) WHERE "id" = ${literal(playlist.id)}`,
        ),
      ]);
      return jsonResult({ removed: deleted!.meta.changes, tracks_count: await tracksCount(playlist.id) });
    },

    reorder_playlist: async (args: Args) => {
      const ids = args.playlist_track_ids as number[];
      await rest("PATCH", `/playlists/${Number(args.playlist_id)}/track_order`, { playlist_track_ids: ids });
      return jsonResult({ reordered: ids.length });
    },

    create_playlist_from_album: async (args: Args) => {
      const album = await owned<AlbumRow>(c, "albums", args.album_id);
      const name = presence(typeof args.name === "string" ? args.name : null) ?? album.title;
      const playlist = await rest<{ id: number }>("POST", "/playlists", { playlist: { name } });
      const ids = await albumTrackIds(album.id);
      const added = ids.length ? await addTracks(db, playlist.id, ids, now()) : 0;
      return jsonResult({ ...(await playlistAnswer(playlist.id)), added });
    },

    favorite: async (args: Args) =>
      jsonResult(
        await rest("POST", "/favorites", { favorable_type: args.favorable_type, favorable_id: args.favorable_id }),
      ),

    unfavorite: async (args: Args) => {
      const table = { Track: "tracks", Album: "albums", Artist: "artists" }[args.favorable_type as string]!;
      await owned(c, table, args.favorable_id);
      const favorite = await db
        .prepare(
          `SELECT "id" FROM "favorites" WHERE "user_id" = ? AND "favorable_type" = ? AND "favorable_id" = ? LIMIT 1`,
        )
        .bind(user, args.favorable_type, args.favorable_id)
        .first<number>("id");
      if (favorite !== null) await db.prepare(`DELETE FROM "favorites" WHERE "id" = ?`).bind(favorite).run();
      return jsonResult({ removed: favorite !== null });
    },

    upload_track: async (args: Args) => uploadTrack(c, args),

    import_youtube_playlist: async (args: Args) =>
      jsonResult(
        await rest("POST", "/youtube_imports", {
          url: args.url,
          category: presence(typeof args.category === "string" ? args.category : null) ?? "music",
          ...compact({ playlist_id: args.playlist_id, new_playlist_name: args.new_playlist_name }),
        }),
      ),
  };

  // UpdateTracks.apply: one edit through TrackRetagService, its failure reported as its row.
  async function retag(edit: Args) {
    const changes = compact({
      title: edit.title,
      artist_name: edit.artist,
      album_title: edit.album,
      release_year: edit.year,
    });
    try {
      const track: RetaggedTrack = Object.keys(changes).length
        ? await rest<RetaggedTrack>("PATCH", `/tracks/${Number(edit.track_id)}`, { track: changes })
        : await fullTrack(db, await owned<TrackRow>(c, "tracks", edit.track_id));
      return {
        track_id: track.id,
        updated: true,
        title: track.title,
        artist: track.artist.name,
        album: track.album.title,
        release_year: track.release_year,
      };
    } catch (error) {
      if (error instanceof RecordNotFound)
        return { track_id: edit.track_id, updated: false, error: "Record not found" };
      if (error instanceof Refusal) return { track_id: edit.track_id, updated: false, error: error.message };
      throw error;
    }
  }
};

// UploadTrack: strict base64 audio, at most 50 MB, filed under the artist and album given. Its tags are
// read on the Mac later (src/work), where what the agent gave still wins.
async function uploadTrack(c: Context<SignedIn>, args: Args) {
  const base64 = String(args.audio_base64);
  if (!STRICT_BASE64.test(base64)) return errorResult("audio_base64 is not valid base64");
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  if (bytes.length > MAX_UPLOAD_BYTES)
    return errorResult(`Audio exceeds the ${MAX_UPLOAD_BYTES / 1024 / 1024} MB limit`);
  const filename = String(args.filename);
  if (!EXTENSION.test(filename)) return errorResult("filename must include an extension (e.g. song.mp3)");

  const text = (value: unknown) => presence(typeof value === "string" ? value : null);
  const owner = await resolveArtistAlbum(c, {
    artistName: text(args.artist_name),
    albumTitle: text(args.album_title),
    year: typeof args.year === "number" ? args.year : null,
    genre: text(args.genre),
  });
  const blob = newBlob(new File([bytes], filename), bytes, contentType({ name: filename }));
  const saved = await saveTrack(c, {
    title: text(args.title) ?? filename.replace(EXTENSION, ""),
    ...owner,
    columns: {
      track_number: typeof args.track_number === "number" ? args.track_number : null,
      disc_number: typeof args.disc_number === "number" ? args.disc_number : 1,
      file_format: formatOf(filename),
      file_size: bytes.length,
    },
    upload: () => putObject(c.env, blob.key, bytes, blob.content_type, blob.checksum),
    attachment: (now) => attachBlob(c.env.DB, blob, { type: "Track", name: "audio_file" }, now),
    tags: { given: givenFields(args), cover: false },
  });
  if (Array.isArray(saved)) return errorResult(saved.join(", "));
  return jsonResult({ ...(await fullTrack(c.env.DB, saved as TrackRow)), created: true });
}

// The arguments UploadTrack lets win over the tags: text that is present, and numbers.
function givenFields(args: Args): Record<string, string | number> {
  const given: Record<string, string | number> = {};
  for (const name of ["title", "artist_name", "album_title", "genre"]) {
    const value = args[name];
    if (typeof value === "string" && value.trim() !== "") given[name] = value;
  }
  for (const name of ["year", "track_number", "disc_number"]) {
    const value = args[name];
    if (typeof value === "number") given[name] = value;
  }
  return given;
}
