// The write cases, in the order parity/writes.ts runs them. A case may count on the ones before it. Ids
// come from Rails' copy, which holds no writes when a run starts.
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type { WriteCase } from "./requests.ts";
import { RAILS_DB } from "./tables.ts";

export function writeCases(): WriteCase[] {
  const db = new DatabaseSync(RAILS_DB, { readOnly: true });
  const ids = (sql: string) => (db.prepare(sql).all() as { id: number }[]).map((row) => row.id);
  const user = (db.prepare("SELECT user_id AS id FROM api_keys WHERE name = 'parity'").get() as { id: number }).id;
  const unfavored = (table: string, type: string) =>
    ids(`SELECT id FROM ${table} WHERE user_id = ${user} AND id NOT IN
      (SELECT favorable_id FROM favorites WHERE user_id = ${user} AND favorable_type = '${type}') ORDER BY id LIMIT 3`);
  const favorites = db
    .prepare(
      `SELECT id, favorable_type AS type, favorable_id AS favorable FROM favorites WHERE user_id = ${user}
      AND favorable_type IN ('Track', 'Album') ORDER BY id LIMIT 3`,
    )
    .all() as { id: number; type: string; favorable: number }[];
  const playlistSeq = (db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'playlists'").get() as { seq: number })
    .seq;
  const biggest = db
    .prepare(
      `SELECT playlist_id AS id FROM playlist_tracks WHERE playlist_id IN (SELECT id FROM playlists WHERE user_id = ${user})
      GROUP BY playlist_id ORDER BY COUNT(*) DESC LIMIT 1`,
    )
    .get() as { id: number };
  const playlistIds: PlaylistIds = {
    tracks: ids(`SELECT id FROM tracks WHERE user_id = ${user} ORDER BY id LIMIT 3`),
    othersTracks: ids(`SELECT id FROM tracks WHERE user_id != ${user} LIMIT 1`),
    renamed: ids(`SELECT id FROM playlists WHERE user_id = ${user} AND id != ${biggest.id} ORDER BY id LIMIT 1`)[0]!,
    biggest: biggest.id,
    othersPlaylists: ids(`SELECT id FROM playlists WHERE user_id != ${user} LIMIT 1`),
    firstCreated: playlistSeq + 1,
  };
  const one = (sql: string) => (db.prepare(sql).get() as { id: number }).id;
  const notIn = (playlist: number) =>
    ids(`SELECT id FROM tracks WHERE user_id = ${user} AND id NOT IN
      (SELECT track_id FROM playlist_tracks WHERE playlist_id = ${playlist}) ORDER BY id LIMIT 3`);
  const firstEntry = (playlist: number) =>
    one(`SELECT id FROM playlist_tracks WHERE playlist_id = ${playlist} ORDER BY position LIMIT 1`);
  const gappy = one(`SELECT playlist_id AS id FROM playlist_tracks WHERE playlist_id IN
    (SELECT id FROM playlists WHERE user_id = ${user}) GROUP BY playlist_id HAVING MIN(position) > 1 LIMIT 1`);
  const doubled = db
    .prepare(
      `SELECT playlist_id, track_id FROM playlist_tracks WHERE playlist_id IN
      (SELECT id FROM playlists WHERE user_id = ${user}) GROUP BY 1, 2 HAVING COUNT(*) > 1 LIMIT 1`,
    )
    .get() as { playlist_id: number; track_id: number };
  const entryIds: EntryIds = {
    biggest: biggest.id,
    biggestNewTracks: notIn(biggest.id),
    biggestTrack: one(`SELECT track_id AS id FROM playlist_tracks WHERE playlist_id = ${biggest.id} LIMIT 1`),
    middleOfBiggest: one(`SELECT id FROM playlist_tracks WHERE playlist_id = ${biggest.id}
      ORDER BY position LIMIT 1 OFFSET 600`),
    gappy,
    firstOfGappy: firstEntry(gappy),
    doubled: { playlist: doubled.playlist_id, track: doubled.track_id },
    firstOfBiggest: firstEntry(biggest.id),
    albumTarget: one(`SELECT id FROM playlists WHERE user_id = ${user}
      AND id NOT IN (${playlistIds.renamed}, ${biggest.id}, ${gappy}, ${doubled.playlist_id}) ORDER BY id LIMIT 1`),
    tiedAlbum: one(`SELECT album_id AS id FROM tracks WHERE user_id = ${user}
      GROUP BY album_id, disc_number, track_number ORDER BY COUNT(*) DESC LIMIT 1`),
    twoDiscAlbum: one(`SELECT album_id AS id FROM tracks WHERE user_id = ${user}
      GROUP BY album_id HAVING COUNT(DISTINCT disc_number) > 1 LIMIT 1`),
    othersAlbums: ids(`SELECT id FROM albums WHERE user_id != ${user} LIMIT 1`),
  };
  const taken = [playlistIds.renamed, biggest.id, gappy, doubled.playlist_id, entryIds.albumTarget].join(", ");
  const candidates = `SELECT id FROM playlists WHERE user_id = ${user} AND id NOT IN (${taken})`;
  const orderTarget = one(`SELECT playlist_id AS id FROM playlist_tracks WHERE playlist_id IN (${candidates})
    GROUP BY playlist_id ORDER BY COUNT(*) DESC LIMIT 1`);
  const pair = db
    .prepare(
      `SELECT a.playlist_id AS survivor, b.playlist_id AS source FROM playlist_tracks a
      JOIN playlist_tracks b ON a.track_id = b.track_id AND a.playlist_id < b.playlist_id
      WHERE a.playlist_id IN (${candidates}) AND b.playlist_id IN (${candidates})
        AND ${orderTarget} NOT IN (a.playlist_id, b.playlist_id)
      ORDER BY a.playlist_id, b.playlist_id LIMIT 1`,
    )
    .get() as { survivor: number; source: number };
  const orderIds: OrderIds = {
    target: orderTarget,
    entries: ids(`SELECT id FROM playlist_tracks WHERE playlist_id = ${orderTarget} ORDER BY position`),
    elsewhere: entryIds.firstOfBiggest,
    empty: playlistIds.firstCreated,
    survivor: pair.survivor,
    source: pair.source,
    doubled: doubled.playlist_id,
  };
  // Two playlists of the copy that no other case touches, for the Subsonic cases that shuffle and
  // delete one: in a whole run, the REST cases have destroyed firstCreated and biggest by then.
  const used = [taken, orderTarget, pair.survivor, pair.source].join(", ");
  const [spareToShuffle, spareToDelete] = ids(`SELECT playlist_id AS id FROM playlist_tracks WHERE playlist_id IN
    (SELECT id FROM playlists WHERE user_id = ${user} AND id NOT IN (${used}))
    GROUP BY playlist_id HAVING COUNT(*) >= 2 ORDER BY playlist_id LIMIT 2`) as [number, number];
  const taggingIds: TaggingIds = {
    track: ids(`SELECT id FROM tracks WHERE user_id = ${user} ORDER BY id LIMIT 1`)[0]!,
    album: ids(`SELECT id FROM albums WHERE user_id = ${user} ORDER BY id LIMIT 1`)[0]!,
    artist: ids(`SELECT id FROM artists WHERE user_id = ${user} ORDER BY id LIMIT 1`)[0]!,
    genre: (db.prepare("SELECT name FROM tags WHERE tag_type = 'genre' ORDER BY id LIMIT 1").get() as { name: string })
      .name,
    existing: ids(`SELECT id FROM taggings WHERE user_id = ${user} ORDER BY id LIMIT 1`)[0]!,
    others: ids(`SELECT id FROM taggings WHERE user_id != ${user} LIMIT 1`),
    firstCreated:
      (db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'taggings'").get() as { seq: number }).seq + 1,
  };
  const artists = artistFixtures(db, user);
  const albums = albumFixtures(db, user, artists);
  const tracks = trackFixtures(db, user, artists, albums);
  const merges = mergeFixtures(db, user, {
    artists: [taggingIds.artist, ...unfavored("artists", "Artist")],
    albums: [taggingIds.album, ...unfavored("albums", "Album")],
    tracks: [taggingIds.track],
    fixtures: { artists, albums, tracks },
  });
  const cases = [
    ...taggingCases(taggingIds),
    ...playlistCases(playlistIds),
    ...playlistEntryCases(entryIds),
    ...playlistOrderCases(orderIds),
    ...playHistoryCases(
      ids(`SELECT id FROM tracks WHERE user_id = ${user} ORDER BY id LIMIT 3`),
      ids(`SELECT id FROM tracks WHERE user_id != ${user} LIMIT 1`),
    ),
    ...favoriteCases(
      {
        Track: unfavored("tracks", "Track"),
        Album: unfavored("albums", "Album"),
        Artist: unfavored("artists", "Artist"),
      },
      favorites,
    ),
    ...playlistDestroyCases(playlistIds),
    ...artistCases(artists),
    ...albumCases(albums),
    ...trackCases(tracks),
    ...mergeCases(merges),
    ...coverCases({
      covered: ids(`SELECT id FROM albums WHERE user_id = ${user} AND id IN
        (SELECT record_id FROM active_storage_attachments WHERE record_type = 'Album' AND name = 'cover_image')
        ORDER BY id DESC LIMIT 3`),
      coverless: ids(`SELECT id FROM albums WHERE user_id = ${user} AND id NOT IN
        (SELECT record_id FROM active_storage_attachments WHERE record_type = 'Album' AND name = 'cover_image')
        ORDER BY id DESC LIMIT 2`),
    }),
    ...youtubeImportCases(user, playlistIds.renamed),
    ...subsonicFolderCases({
      folderSeq: one(`SELECT seq AS id FROM sqlite_sequence WHERE name = 'folders'`),
      loose: ids(`SELECT id FROM videos WHERE user_id = ${user} AND folder_id IS NULL ORDER BY id LIMIT 4`),
      filed: one(`SELECT id FROM videos WHERE user_id = ${user} AND folder_id IS NOT NULL ORDER BY id LIMIT 1`),
      nested: one(`SELECT id FROM folders WHERE user_id = ${user} AND parent_id IS NOT NULL
        AND id IN (SELECT folder_id FROM videos) ORDER BY id LIMIT 1`),
    }),
    ...subsonicWriteCases({
      user,
      tracks: playlistIds.tracks,
      playlist: playlistIds.renamed,
      toShuffle: spareToShuffle,
      toDelete: spareToDelete,
      album: one(`SELECT id FROM albums WHERE user_id = ${user} ORDER BY id LIMIT 1`),
      artist: one(`SELECT id FROM artists WHERE user_id = ${user} ORDER BY id LIMIT 1`),
      video: one(`SELECT id FROM videos WHERE user_id = ${user} AND id NOT IN
        (SELECT video_id FROM video_playback_positions WHERE user_id = ${user}) ORDER BY id LIMIT 1`),
    }),
    ...profileCases(),
    ...deviceSignInCases(user),
    ...uploadCases({
      silent: ids(`SELECT id FROM tracks WHERE user_id = ${user} AND id NOT IN
        (SELECT record_id FROM active_storage_attachments WHERE record_type = 'Track' AND name = 'audio_file')
        ORDER BY id DESC LIMIT 3`),
      playable: one(`SELECT id FROM tracks WHERE user_id = ${user} AND id IN
        (SELECT record_id FROM active_storage_attachments WHERE record_type = 'Track' AND name = 'audio_file')
        ORDER BY id DESC LIMIT 1`),
    }),
    ...importCases({
      videoSeq: one(`SELECT seq AS id FROM sqlite_sequence WHERE name = 'videos'`),
      silent: db
        .prepare(
          `SELECT t.title, ar.name AS artist, al.title AS album, t.track_number FROM tracks t
          JOIN artists ar ON ar.id = t.artist_id JOIN albums al ON al.id = t.album_id
          WHERE t.user_id = ${user} AND t.id NOT IN (SELECT record_id FROM active_storage_attachments
          WHERE record_type = 'Track' AND name = 'audio_file') ORDER BY t.id LIMIT 1`,
        )
        .get() as unknown as ImportedTrack,
      known: db
        .prepare(
          `SELECT t.title, ar.name AS artist, al.title AS album, t.track_number FROM tracks t
          JOIN artists ar ON ar.id = t.artist_id JOIN albums al ON al.id = t.album_id
          WHERE t.user_id = ${user} ORDER BY t.id LIMIT 2`,
        )
        .all() as unknown as ImportedTrack[],
    }),
  ];
  db.close();
  return cases;
}

const write = (
  name: string,
  method: WriteCase["method"],
  path: string,
  tables: string[],
  extra: Partial<WriteCase> = {},
): WriteCase => ({
  name,
  method,
  path,
  tables,
  ...extra,
});

function playHistoryCases(tracks: number[], others: number[]): WriteCase[] {
  const play = (what: string, extra: Partial<WriteCase>, expect: WriteCase["expect"] = "ok") =>
    write(`rest/play_histories create ${what}`, "POST", "/api/v1/play_histories", ["play_histories"], {
      expect,
      ...extra,
    });
  return [
    play("a track", { json: { track_id: tracks[0] } }),
    play("the same track again", { json: { track_id: tracks[0] } }),
    play("an id with junk after it", { json: { track_id: `${tracks[1]}abc` } }),
    play("from a form", { form: true, params: { track_id: String(tracks[2]) } }),
    play("an unknown track", { json: { track_id: 999999 } }, "error"),
    play("no track", { json: {} }, "error"),
    ...others.map((id) => play("another user's track", { json: { track_id: id } }, "error")),
  ];
}

function favoriteCases(
  unfavored: Record<"Track" | "Album" | "Artist", number[]>,
  existing: { id: number; type: string; favorable: number }[],
): WriteCase[] {
  const create = (what: string, json: unknown, expect: WriteCase["expect"] = "ok") =>
    write(`rest/favorites create ${what}`, "POST", "/api/v1/favorites", ["favorites"], { json, expect });
  const destroy = (
    what: string,
    id: number | string,
    params: Record<string, string> = {},
    expect: WriteCase["expect"] = "ok",
  ) => write(`rest/favorites destroy ${what}`, "DELETE", `/api/v1/favorites/${id}`, ["favorites"], { params, expect });
  const [track, album, artist] = [unfavored.Track[0]!, unfavored.Album[0]!, unfavored.Artist[0]!];
  const [first, second] = existing;
  return [
    create("a track", { favorable_type: "Track", favorable_id: track }),
    create("the same track again", { favorable_type: "Track", favorable_id: track }),
    create("an album", { favorable_type: "Album", favorable_id: album }),
    create("an artist by a string id", { favorable_type: "Artist", favorable_id: String(artist) }),
    ...(first
      ? [create("a favorite from the copy", { favorable_type: first.type, favorable_id: first.favorable })]
      : []),
    create("a radio station", { favorable_type: "InternetRadioStation", favorable_id: 1 }, "error"),
    create("no type", { favorable_id: track }, "error"),
    create("an unknown artist", { favorable_type: "Artist", favorable_id: 999999 }, "error"),
    destroy("by what it favors", 0, { favorable_type: "Track", favorable_id: String(track) }),
    destroy("the same one again", 0, { favorable_type: "Track", favorable_id: String(track) }, "error"),
    ...(first ? [destroy("by id", first.id), destroy("the same id again", first.id, {}, "error")] : []),
    ...(second
      ? [destroy("by type over an id", 999999, { favorable_type: second.type, favorable_id: String(second.favorable) })]
      : []),
    destroy("an unknown id", 999999, {}, "error"),
    destroy("0 with no type", 0, {}, "error"),
  ];
}

interface PlaylistIds {
  tracks: number[];
  othersTracks: number[];
  renamed: number; // one of the user's playlists
  biggest: number; // the user's playlist with the most entries
  othersPlaylists: number[];
  firstCreated: number; // the id the first playlist created in the run gets
}

function playlistCases(ids: PlaylistIds): WriteCase[] {
  const tables = ["playlists", "playlist_tracks"];
  const [first, second, third] = ids.tracks as [number, number, number];
  // A 400 or 500 from Rails is its HTML error page, so only the status can match.
  const failure = { expect: "error" as const, compare: "status" as const };
  const create = (what: string, extra: Partial<WriteCase>) =>
    write(`rest/playlists create ${what}`, "POST", "/api/v1/playlists", tables, extra);
  const update = (what: string, id: number, extra: Partial<WriteCase>, method: WriteCase["method"] = "PATCH") =>
    write(`rest/playlists update ${what}`, method, `/api/v1/playlists/${id}`, tables, extra);
  return [
    create("nested in JSON", { json: { playlist: { name: "Parity Nested" } } }),
    create("flat in JSON", { json: { name: "Parity Flat" } }),
    create("nested in a form", { form: true, params: { "playlist[name]": "Parity Form" } }),
    create("flat in a form", { form: true, params: { name: "Parity Refused" }, ...failure }),
    create("with tracks", {
      json: {
        playlist: { name: "Parity Tracks" },
        track_ids: [second, first, second, `${third}abc`, ...ids.othersTracks, 999999, null],
      },
    }),
    create("with tracks in a form", {
      raw: {
        text: `playlist[name]=Parity+Form+Tracks&track_ids[]=${third}&track_ids[]=${first}`,
        type: "application/x-www-form-urlencoded",
      },
    }),
    create("named in the query string and the body", {
      params: { "playlist[name]": "Parity Query" },
      json: { playlist: { name: "Parity Body" } },
    }),
    create("a number for a name", { json: { playlist: { name: 5 } } }),
    create("true for a name", { json: { playlist: { name: true } } }),
    create("a blank name", { json: { playlist: { name: "" } }, expect: "error" }),
    create("a Unicode space for a name", { json: { playlist: { name: " \u3000" } }, expect: "error" }),
    create("a list for a name", { json: { playlist: { name: ["x"] } }, expect: "error" }),
    create("no playlist", { json: {}, ...failure }),
    create("a string for the playlist", { json: { playlist: "x" }, ...failure }),
    create("a string for track_ids", { json: { playlist: { name: "Parity Saved" }, track_ids: "1,2" }, ...failure }),
    update("a new name", ids.renamed, { json: { playlist: { name: "Parity Renamed" } } }),
    update("the same name, flat, by PUT", ids.renamed, { json: { name: "Parity Renamed" } }, "PUT"),
    update("a blank name", ids.renamed, { json: { playlist: { name: " " } }, expect: "error" }),
    update("an empty playlist", ids.renamed, { json: { playlist: {} }, ...failure }),
    update("an unknown playlist", 999999, { json: { playlist: { name: "x" } }, expect: "error" }),
    update("an unknown playlist with no name", 999999, { json: {}, expect: "error" }),
    update("a body that doesn't parse", 999999, { raw: { text: "{", type: "application/json" }, ...failure }),
    ...ids.othersPlaylists.map((id) =>
      update("another user's playlist", id, { json: { playlist: { name: "x" } }, expect: "error" }),
    ),
  ];
}

// Destroys go last: the biggest playlist is the fixture later cases would reorder.
function playlistDestroyCases(ids: PlaylistIds): WriteCase[] {
  const tables = ["playlists", "playlist_tracks"];
  const destroy = (what: string, id: number, extra: Partial<WriteCase> = {}) =>
    write(`rest/playlists destroy ${what}`, "DELETE", `/api/v1/playlists/${id}`, tables, extra);
  return [
    destroy("one created in the run", ids.firstCreated),
    destroy("the same one again", ids.firstCreated, { expect: "error" }),
    destroy("a body that doesn't parse", 999999, {
      raw: { text: "{", type: "application/json" },
      expect: "error",
      compare: "status",
    }),
    destroy("the biggest", ids.biggest),
    destroy("an unknown one", 999999, { expect: "error" }),
    ...ids.othersPlaylists.map((id) => destroy("another user's", id, { expect: "error" })),
  ];
}

interface EntryIds {
  biggest: number; // positions with gaps, up to well past its count
  biggestNewTracks: number[]; // tracks not in it
  biggestTrack: number; // a track in it
  middleOfBiggest: number; // an entry with gaps after it
  firstOfBiggest: number; // an entry of another playlist than gappy
  gappy: number; // a playlist whose positions start past 1
  firstOfGappy: number;
  doubled: { playlist: number; track: number }; // a track a playlist holds twice
  albumTarget: number; // a playlist from the copy, so a touched updated_at would show
  tiedAlbum: number; // tracks that tie on disc and track number, so the query plan orders them
  twoDiscAlbum: number;
  othersAlbums: number[];
}

function playlistEntryCases(ids: EntryIds): WriteCase[] {
  const tables = ["playlists", "playlist_tracks"];
  const failure = { expect: "error" as const, compare: "status" as const };
  const add = (what: string, playlist: number, extra: Partial<WriteCase>) =>
    write(`rest/playlist_tracks create ${what}`, "POST", `/api/v1/playlists/${playlist}/tracks`, tables, extra);
  const remove = (what: string, playlist: number, entry: number, extra: Partial<WriteCase> = {}) =>
    write(
      `rest/playlist_tracks destroy ${what}`,
      "DELETE",
      `/api/v1/playlists/${playlist}/tracks/${entry}`,
      tables,
      extra,
    );
  const [a, b, c] = ids.biggestNewTracks as [number, number, number];
  return [
    add("track_ids after a gap", ids.biggest, { json: { track_ids: [a, ids.biggestTrack, a, `${b}abc`, 999999] } }),
    add("track_ids in a form", ids.biggest, {
      raw: { text: `track_ids[]=${c}&track_ids[]=${a}`, type: "application/x-www-form-urlencoded" },
    }),
    add("one track", ids.gappy, { json: { track_id: a } }),
    add("one track it holds", ids.gappy, { json: { track_id: String(a) } }),
    add("one track a playlist holds twice", ids.doubled.playlist, { json: { track_id: ids.doubled.track } }),
    add("an album whose tracks tie", ids.albumTarget, { json: { album_id: ids.tiedAlbum } }),
    add("an album on two discs", ids.albumTarget, { json: { album_id: String(ids.twoDiscAlbum) } }),
    add("track_ids over album_id", ids.albumTarget, { json: { track_ids: [c], album_id: 999999 } }),
    add("an unknown album", ids.albumTarget, { json: { album_id: 999999 }, expect: "error" }),
    ...ids.othersAlbums.map((album) =>
      add("another user's album", ids.albumTarget, { json: { album_id: album }, expect: "error" }),
    ),
    add("an unknown track", ids.albumTarget, { json: { track_id: 999999 }, expect: "error" }),
    add("nothing to add", ids.albumTarget, { json: { track_ids: [], album_id: "" }, expect: "error" }),
    add("to an unknown playlist", 999999, { json: { track_id: a }, expect: "error" }),
    add("a body that doesn't parse", ids.albumTarget, { raw: { text: "{", type: "application/json" }, ...failure }),
    add("a string for track_ids", ids.albumTarget, { json: { track_ids: "1,2" }, ...failure }),
    remove("the first of a list that starts past 1", ids.gappy, ids.firstOfGappy),
    remove("the same one again", ids.gappy, ids.firstOfGappy, { expect: "error" }),
    remove("one with gaps after it", ids.biggest, ids.middleOfBiggest),
    remove("an entry of another playlist", ids.gappy, ids.firstOfBiggest, { expect: "error" }),
    remove("from an unknown playlist", 999999, ids.firstOfGappy, { expect: "error" }),
  ];
}

interface OrderIds {
  target: number; // the biggest playlist no earlier case touches
  entries: number[]; // its entry ids, by position
  elsewhere: number; // an entry of another playlist
  empty: number; // a playlist made in the run, with no entries
  survivor: number; // two playlists that share a track
  source: number;
  doubled: number; // a playlist that holds a track twice
}

function playlistOrderCases(ids: OrderIds): WriteCase[] {
  const tables = ["playlists", "playlist_tracks"];
  const failure = { expect: "error" as const, compare: "status" as const };
  const order = (what: string, playlist: number, extra: Partial<WriteCase>, method: WriteCase["method"] = "PATCH") =>
    write(`rest/track_order update ${what}`, method, `/api/v1/playlists/${playlist}/track_order`, tables, extra);
  const shuffle = (what: string, playlist: number, extra: Partial<WriteCase> = {}) =>
    write(`rest/shuffle create ${what}`, "POST", `/api/v1/playlists/${playlist}/shuffle`, tables, extra);
  const merge = (what: string, survivor: number, extra: Partial<WriteCase>) =>
    write(`rest/merge create ${what}`, "POST", `/api/v1/playlists/${survivor}/merge`, tables, extra);
  const reversed = [...ids.entries].reverse();
  return [
    order("reversed", ids.target, { json: { playlist_track_ids: reversed.map(String) } }),
    order("an entry left out", ids.target, { json: { playlist_track_ids: ids.entries.slice(1) }, expect: "error" }),
    order("another playlist's entry", ids.target, {
      json: { playlist_track_ids: [...ids.entries.slice(1), ids.elsewhere] },
      expect: "error",
    }),
    order("an empty list", ids.target, { json: { playlist_track_ids: [] }, expect: "error" }),
    order("a string", ids.target, { json: { playlist_track_ids: "1,2" }, expect: "error" }),
    order("true among the ids", ids.target, {
      json: { playlist_track_ids: [true, ...ids.entries.slice(1)] },
      ...failure,
    }),
    order("an unknown playlist", 999999, { json: { playlist_track_ids: ids.entries }, expect: "error" }),
    shuffle("a big playlist", ids.target, { shuffles: ids.target }),
    order("back as it was, by PUT", ids.target, { json: { playlist_track_ids: ids.entries } }, "PUT"),
    shuffle("an empty playlist", ids.empty),
    shuffle("an unknown playlist", 999999, { expect: "error" }),
    merge("a playlist that shares a track", ids.survivor, { json: { source_playlist_id: ids.source } }),
    merge("one that holds a track twice", ids.survivor, { json: { source_playlist_id: String(ids.doubled) } }),
    merge("a playlist into itself", ids.survivor, { json: { source_playlist_id: ids.survivor }, expect: "error" }),
    merge("an unknown source", ids.survivor, { json: { source_playlist_id: 999999 }, expect: "error" }),
    merge("no source", ids.survivor, { json: {}, expect: "error" }),
    merge("into an unknown playlist", 999999, { json: { source_playlist_id: ids.target }, expect: "error" }),
  ];
}

interface TaggingIds {
  track: number;
  album: number;
  artist: number;
  genre: string; // a genre tag's name, from the copy
  existing: number; // one of the user's taggings
  others: number[]; // another user's tagging
  firstCreated: number; // the id the first tagging made in the run gets
}

function taggingCases(ids: TaggingIds): WriteCase[] {
  const tables = ["tags", "taggings"];
  const create = (what: string, body: Record<string, unknown>, expect: WriteCase["expect"] = "ok") =>
    write(`rest/taggings create ${what}`, "POST", "/api/v1/taggings", tables, { json: body, expect });
  const onTrack = { taggable_type: "Track", taggable_id: ids.track };
  const destroy = (what: string, id: number, expect: WriteCase["expect"] = "ok") =>
    write(`rest/taggings destroy ${what}`, "DELETE", `/api/v1/taggings/${id}`, tables, { expect });
  return [
    create("a new tag, stripped and downcased", { name: "  Parity ΣΑΣ\n", tag_type: "genre", ...onTrack }),
    create("the same again", { name: "parity σασ", tag_type: "genre", ...onTrack }),
    create("an album, with a tag from the copy", {
      name: ids.genre.toUpperCase(),
      tag_type: "genre",
      taggable_type: "Album",
      taggable_id: ids.album,
    }),
    create("an artist by a string id", {
      name: "parity mood",
      tag_type: "mood",
      taggable_type: "Artist",
      taggable_id: String(ids.artist),
    }),
    create("true for a name", { name: true, tag_type: "mood", ...onTrack }),
    create("a number for a name", { name: 5, tag_type: "genre", ...onTrack }),
    write("rest/taggings create from a form", "POST", "/api/v1/taggings", tables, {
      form: true,
      params: { name: "Parity Form", tag_type: "genre", taggable_type: "Track", taggable_id: String(ids.track) },
    }),
    create("a blank name", { name: "  ", tag_type: "genre", ...onTrack }, "error"),
    create("another tag type", { name: "x", tag_type: "style", ...onTrack }, "error"),
    create("no tag type", { name: "x", ...onTrack }, "error"),
    create("no name and no tag type", onTrack, "error"),
    create("a video", { name: "x", tag_type: "genre", taggable_type: "Video", taggable_id: 1 }, "error"),
    create("an unknown track", { name: "x", tag_type: "genre", taggable_type: "Track", taggable_id: 999999 }, "error"),
    create("no taggable id", { name: "x", tag_type: "genre", taggable_type: "Track" }, "error"),
    write("rest/taggings create a body that doesn't parse", "POST", "/api/v1/taggings", tables, {
      raw: { text: "{", type: "application/json" },
      expect: "error",
      compare: "status",
    }),
    destroy("one made in the run", ids.firstCreated),
    destroy("one from the copy", ids.existing),
    destroy("the same again", ids.existing, "error"),
    destroy("an unknown one", 999999, "error"),
    ...ids.others.map((id) => destroy("another user's", id, "error")),
  ];
}

interface ArtistIds {
  firstCreated: number; // the id the run's first new artist gets
  existingName: string; // a name the user's library already has
  renamed: { id: number; name: string }; // an artist with a few tracks
  everything: number; // an artist whose tracks have entries, plays, favorites and taggings
  duplicated: number; // an artist with a track that holds two audio attachments
  guest: number; // an artist with a track on another artist's album
  host: number; // an artist whose album holds another artist's track
}

// Picked from the copy. Each destroy target differs from the others, so every case takes something.
function artistFixtures(db: DatabaseSync, user: number): ArtistIds {
  const one = (sql: string) => (db.prepare(sql).get() as { id: number }).id;
  const taken: number[] = [];
  const pick = (sql: string) => {
    const id = one(sql.replaceAll("<taken>", taken.length ? taken.join(", ") : "0"));
    taken.push(id);
    return id;
  };
  const trackOf = (rows: string) => `EXISTS (SELECT 1 FROM ${rows} WHERE t.artist_id = a.id)`;
  const everything = pick(`SELECT a.id FROM artists a WHERE a.user_id = ${user} AND a.id NOT IN (<taken>)
    AND ${trackOf("playlist_tracks pt JOIN tracks t ON t.id = pt.track_id")}
    AND ${trackOf("play_histories ph JOIN tracks t ON t.id = ph.track_id")}
    AND ${trackOf("favorites f JOIN tracks t ON t.id = f.favorable_id AND f.favorable_type = 'Track'")}
    AND ${trackOf("taggings g JOIN tracks t ON t.id = g.taggable_id AND g.taggable_type = 'Track'")}
    ORDER BY (SELECT count(*) FROM tracks t WHERE t.artist_id = a.id), a.id LIMIT 1`);
  const duplicated = pick(`SELECT artist_id AS id FROM tracks WHERE user_id = ${user} AND artist_id NOT IN (<taken>)
    AND id IN (SELECT record_id FROM active_storage_attachments WHERE record_type = 'Track' AND name = 'audio_file'
      GROUP BY record_id HAVING count(*) > 1)
    ORDER BY artist_id LIMIT 1`);
  const mixed = `FROM tracks t JOIN albums b ON b.id = t.album_id WHERE t.artist_id != b.artist_id AND t.user_id = ${user}`;
  const guest =
    pick(`SELECT t.artist_id AS id ${mixed} AND t.artist_id NOT IN (<taken>) AND b.artist_id NOT IN (<taken>)
    ORDER BY t.id LIMIT 1`);
  const guestHosts = `SELECT b.artist_id ${mixed} AND t.artist_id = ${guest}`;
  const host = pick(`SELECT b.artist_id AS id ${mixed} AND b.artist_id NOT IN (<taken>) AND t.artist_id NOT IN (<taken>)
    AND b.artist_id NOT IN (${guestHosts}) ORDER BY b.artist_id LIMIT 1`);
  const renamed = db
    .prepare(
      `SELECT a.id, a.name FROM artists a WHERE a.user_id = ${user} AND a.id NOT IN (${taken.join(", ")})
      AND (SELECT count(*) FROM tracks t WHERE t.artist_id = a.id) BETWEEN 3 AND 6 ORDER BY a.id LIMIT 1`,
    )
    .get() as { id: number; name: string };
  const existingName = (
    db
      .prepare(`SELECT name FROM artists WHERE user_id = ${user} AND id != ${renamed.id} ORDER BY id LIMIT 1`)
      .get() as {
      name: string;
    }
  ).name;
  const sequence = db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'artists'").get() as { seq: number };
  return { firstCreated: sequence.seq + 1, existingName, renamed, everything, duplicated, guest, host };
}

function artistCases(ids: ArtistIds): WriteCase[] {
  const failure = { expect: "error" as const, compare: "status" as const };
  const create = (what: string, body: unknown, extra: Partial<WriteCase> = {}) =>
    write(`rest/artists create ${what}`, "POST", "/api/v1/artists", ["artists"], { json: body, ...extra });
  const update = (
    what: string,
    id: number,
    body: unknown,
    extra: Partial<WriteCase> = {},
    method: WriteCase["method"] = "PATCH",
  ) =>
    write(`rest/artists update ${what}`, method, `/api/v1/artists/${id}`, ["artists", "tracks_search"], {
      json: body,
      ...extra,
    });
  const cascade = [
    "artists",
    "albums",
    "tracks",
    "playlists",
    "playlist_tracks",
    "play_histories",
    "favorites",
    "taggings",
    "active_storage_attachments",
    "active_storage_blobs",
    "tracks_search",
  ];
  const destroy = (what: string, id: number, expect: WriteCase["expect"] = "ok") =>
    write(`rest/artists destroy ${what}`, "DELETE", `/api/v1/artists/${id}`, cascade, { expect });
  return [
    create("nested", { artist: { name: "Parity Artist" } }),
    create("flat, a podcast, with columns it doesn't permit", {
      name: "Parity Podcast",
      category: "podcast",
      image_url: "x",
      user_id: 1,
    }),
    write("rest/artists create from a form", "POST", "/api/v1/artists", ["artists"], {
      form: true,
      params: { "artist[name]": "Parity Form Artist", "artist[category]": "music" },
    }),
    create("a number for a name", { artist: { name: 5 } }),
    create("a name made in the run", { artist: { name: "Parity Artist" } }, { expect: "error" }),
    create("that name in another case", { artist: { name: "parity artist" } }),
    create("a name from the copy", { artist: { name: ids.existingName } }, { expect: "error" }),
    create("a blank name", { artist: { name: " \n" } }, { expect: "error" }),
    create("no name", { artist: { category: "music" } }, { expect: "error" }),
    create("a blank name and a blank category", { artist: { name: "", category: "" } }, { expect: "error" }),
    create("a blank name and another category", { artist: { name: "", category: "film" } }, failure),
    create("another category", { artist: { name: "Parity Film", category: "film" } }, failure),
    create("a capitalized category", { artist: { name: "Parity Film", category: "Music" } }, failure),
    create("a blank category", { artist: { name: "Parity Film", category: "" } }, failure),
    create("a null category", { artist: { name: "Parity Film", category: null } }, failure),
    create("true for a category", { artist: { name: "Parity Film", category: true } }, failure),
    create("a string for artist", { artist: "Parity Film" }, failure),
    create("no artist", { other: 1 }, failure),
    write("rest/artists create a body that doesn't parse", "POST", "/api/v1/artists", ["artists"], {
      raw: { text: "{", type: "application/json" },
      ...failure,
    }),
    update("a rename", ids.renamed.id, { artist: { name: "Parity Renamed" } }),
    update("the same name, by PUT", ids.renamed.id, { artist: { name: "Parity Renamed" } }, {}, "PUT"),
    update("the category", ids.renamed.id, { artist: { category: "podcast" } }),
    update("a name the user has", ids.renamed.id, { artist: { name: ids.existingName } }, { expect: "error" }),
    update("a blank category", ids.renamed.id, { artist: { category: "" } }, failure),
    update("back, from a flat body", ids.renamed.id, { name: ids.renamed.name, category: "music" }),
    update("one made in the run", ids.firstCreated, { artist: { name: "Parity Artist Renamed" } }),
    update("an unknown artist", 999999, { artist: { name: "x" } }, { expect: "error" }),
    update("an unknown artist, with no params", 999999, {}, { expect: "error" }),
    destroy("one with entries, plays, favorites and taggings", ids.everything),
    destroy("one with duplicate audio attachments", ids.duplicated),
    destroy("one with a track on another artist's album", ids.guest),
    destroy("one whose album holds another artist's track", ids.host),
    destroy("one made in the run", ids.firstCreated),
    destroy("the same again", ids.firstCreated, "error"),
    destroy("an unknown one", 999999, "error"),
  ];
}

interface AlbumIds {
  artist: { id: number; name: string }; // an artist the artist cases leave, with an album
  takenTitle: string; // that album's title
  capitalBeyondAscii: string; // an artist's name with a capital LOWER doesn't fold ("Blue Öyster Cult")
  shouted: string; // an artist's name with a lowercase letter beyond ASCII, its ASCII letters capitalized
  moved: number; // an album that holds another artist's track
  retitled: number; // an album with a few tracks of its own artist
  destroyed: number; // an album with a cover whose tracks have entries, plays and favorites
  firstCreated: number; // the id the run's first new album gets
}

// Picked from the copy, away from every artist the artist cases destroy or rename.
function albumFixtures(db: DatabaseSync, user: number, artists: ArtistIds): AlbumIds {
  const spared = [artists.everything, artists.duplicated, artists.guest, artists.host, artists.renamed.id].join(", ");
  const row = <T>(sql: string) => db.prepare(sql).get() as T;
  const one = (sql: string) => row<{ id: number }>(sql).id;
  const artist = row<{ id: number; name: string }>(`SELECT a.id, a.name FROM artists a WHERE a.user_id = ${user}
    AND a.id NOT IN (${spared}) AND EXISTS (SELECT 1 FROM albums b WHERE b.artist_id = a.id) ORDER BY a.id LIMIT 1`);
  const names = (
    db.prepare(`SELECT name FROM artists WHERE user_id = ${user} ORDER BY id`).all() as { name: string }[]
  ).map((named) => named.name);
  const beyondAscii = (letter: string) => letter.charCodeAt(0) > 127;
  const capitalBeyondAscii = names.find((name) => [...name].some((ch) => beyondAscii(ch) && ch !== ch.toLowerCase()))!;
  const lowerBeyondAscii = names.find((name) =>
    [...name].some((ch) => beyondAscii(ch) && ch !== ch.toUpperCase() && ch.toUpperCase().length === 1),
  )!;
  const untouched = `b.user_id = ${user} AND b.artist_id NOT IN (${spared})
    AND NOT EXISTS (SELECT 1 FROM tracks t WHERE t.album_id = b.id AND t.artist_id IN (${spared}))`;
  const moved = one(`SELECT b.id FROM albums b WHERE ${untouched}
    AND EXISTS (SELECT 1 FROM tracks t WHERE t.album_id = b.id AND t.artist_id != b.artist_id) ORDER BY b.id LIMIT 1`);
  const retitled = one(`SELECT b.id FROM albums b WHERE ${untouched} AND b.id != ${moved}
    AND (SELECT count(*) FROM tracks t WHERE t.album_id = b.id) BETWEEN 3 AND 8 ORDER BY b.id LIMIT 1`);
  const hangsOff = (rows: string) =>
    `EXISTS (SELECT 1 FROM ${rows} JOIN tracks t ON t.id = x.track_id WHERE t.album_id = b.id)`;
  const destroyed = one(`SELECT b.id FROM albums b WHERE ${untouched} AND b.id NOT IN (${moved}, ${retitled})
    AND EXISTS (SELECT 1 FROM active_storage_attachments a WHERE a.record_type = 'Album' AND a.record_id = b.id)
    AND ${hangsOff("playlist_tracks x")} AND ${hangsOff("play_histories x")}
    AND EXISTS (SELECT 1 FROM favorites f JOIN tracks t ON t.id = f.favorable_id AND f.favorable_type = 'Track' WHERE t.album_id = b.id)
    ORDER BY b.id LIMIT 1`);
  const takenTitle = row<{ title: string }>(
    `SELECT title FROM albums WHERE artist_id = ${artist.id} ORDER BY id LIMIT 1`,
  ).title;
  const sequence = row<{ seq: number }>("SELECT seq FROM sqlite_sequence WHERE name = 'albums'");
  return {
    artist,
    takenTitle,
    capitalBeyondAscii,
    shouted: lowerBeyondAscii.replace(/[a-z]/g, (letter) => letter.toUpperCase()),
    moved,
    retitled,
    destroyed,
    firstCreated: sequence.seq + 1,
  };
}

function albumCases(ids: AlbumIds): WriteCase[] {
  const failure = { expect: "error" as const, compare: "status" as const };
  const tables = ["artists", "albums"];
  const create = (what: string, body: unknown, extra: Partial<WriteCase> = {}) =>
    write(`rest/albums create ${what}`, "POST", "/api/v1/albums", tables, { json: body, ...extra });
  const moves = ["artists", "albums", "tracks", "tracks_search"];
  const update = (
    what: string,
    id: number,
    body: unknown,
    extra: Partial<WriteCase> = {},
    method: WriteCase["method"] = "PATCH",
  ) => write(`rest/albums update ${what}`, method, `/api/v1/albums/${id}`, moves, { json: body, ...extra });
  const cascade = [
    "artists",
    "albums",
    "tracks",
    "playlists",
    "playlist_tracks",
    "play_histories",
    "favorites",
    "taggings",
    "active_storage_attachments",
    "active_storage_blobs",
    "tracks_search",
  ];
  const destroy = (what: string, id: number, expect: WriteCase["expect"] = "ok") =>
    write(`rest/albums destroy ${what}`, "DELETE", `/api/v1/albums/${id}`, cascade, { expect });
  const under = { artist_id: ids.artist.id };
  return [
    create("under an artist by id", { album: { title: "Parity Album", ...under, year: "1999x", genre: "Parity" } }),
    create("a year of letters", { album: { title: "Parity Album 2", ...under, year: "abc" } }),
    create("a year with an underscore", { album: { title: "Parity Album 3", ...under, year: "1_999" } }),
    create("a fractional year and artist id", {
      album: { title: "Parity Album 4", artist_id: ids.artist.id + 0.7, year: 1.9 },
    }),
    create("true for a year, a blank genre", { album: { title: "Parity Album 5", ...under, year: true, genre: " " } }),
    create("under a new artist by name", { album: { title: "Parity Album", artist_name: "  Parity Album Artist \n" } }),
    create("under that artist again, in capitals", {
      album: { title: "Parity Album 6", artist_name: "PARITY ALBUM ARTIST" },
    }),
    create("a name over an id", { album: { title: "Parity Album 7", ...under, artist_name: ids.artist.name } }),
    create(
      "a name with capitals beyond ASCII",
      { album: { title: "Parity Album 8", artist_name: ids.capitalBeyondAscii } },
      failure,
    ),
    create("a shouted name beyond ASCII", { album: { title: "Parity Album 9", artist_name: ids.shouted } }),
    create("true for a name", { album: { title: "Parity Album 10", artist_name: true } }),
    create("flat, which drops artist_name", { title: "Parity Flat", ...under, artist_name: "Parity Ignored" }),
    write("rest/albums create from a form", "POST", "/api/v1/albums", tables, {
      form: true,
      params: { "album[title]": "Parity Form", "album[artist_name]": "Parity Form Artist", "album[year]": "2001" },
    }),
    create("a title the artist has", { album: { title: ids.takenTitle, ...under } }, { expect: "error" }),
    create(
      "a blank title, under a new artist",
      { album: { title: " ", artist_name: "Parity Never" } },
      { expect: "error" },
    ),
    create("no artist", { album: { title: "Parity Album 11" } }, { expect: "error" }),
    create("an unknown artist", { album: { title: "Parity Album 11", artist_id: 999999 } }, { expect: "error" }),
    create("an artist id of letters", { album: { title: "Parity Album 11", artist_id: "abc" } }, { expect: "error" }),
    create("nothing but a genre", { album: { genre: "x" } }, { expect: "error" }),
    create("a string for album", { album: "Parity" }, failure),
    create("no album", { other: 1 }, failure),
    update("a genre", ids.retitled, { album: { genre: "Parity Genre" } }),
    update("a title", ids.retitled, { album: { title: "Parity Retitled", year: 2001 } }),
    update("nothing new, by PUT", ids.retitled, { album: { title: "Parity Retitled", artist_name: " " } }, {}, "PUT"),
    update("to a new artist by name", ids.moved, { album: { artist_name: "Parity Mover", title: "Parity Moved" } }),
    update("to an artist by id, from a flat body", ids.moved, { artist_id: ids.artist.id }),
    update("a blank title", ids.moved, { album: { title: "" } }, { expect: "error" }),
    update("no artist", ids.moved, { album: { artist_id: null } }, { expect: "error" }),
    update("the run's first album", ids.firstCreated, { album: { title: "Parity Album Renamed" } }),
    update("an unknown album", 999999, { album: { title: "x" } }, { expect: "error" }),
    update("no album params", ids.moved, { x: 1 }, failure),
    destroy("one with a cover, entries, plays and favorites", ids.destroyed),
    destroy("one that was moved", ids.moved),
    destroy("one made in the run", ids.firstCreated),
    destroy("the same again", ids.firstCreated, "error"),
    destroy("an unknown one", 999999, "error"),
  ];
}

interface TrackIds {
  album: { id: number; artist_id: number }; // an album to file new tracks in
  tagged: number; // a track with taggings, for the detail view
  moved: number; // a track to move to another artist's album
  shouted: { name: string; album: string }; // that artist's name with its ASCII letters capitalized, and an album of theirs
  capitalBeyondAscii: string; // an artist's name with a capital LOWER doesn't fold
  destroyed: number; // a track with entries, plays, favorites, taggings and audio
  duplicated: number[]; // a track with two audio attachments, if one is left
  firstCreated: number; // the id the run's first new track gets
}

// Picked from the copy, away from every artist and album the earlier cases destroy, rename or move.
function trackFixtures(db: DatabaseSync, user: number, artists: ArtistIds, albums: AlbumIds): TrackIds {
  const touchedArtists = [artists.everything, artists.duplicated, artists.guest, artists.host, artists.renamed.id];
  const touchedAlbums = `SELECT id FROM albums WHERE id IN (${albums.moved}, ${albums.retitled}, ${albums.destroyed})
    OR artist_id IN (${touchedArtists.join(", ")})`;
  const untouched = `t.user_id = ${user} AND t.artist_id NOT IN (${touchedArtists.join(", ")})
    AND t.album_id NOT IN (${touchedAlbums})`;
  const row = <T>(sql: string) => db.prepare(sql).get() as T;
  const one = (sql: string) => row<{ id: number }>(sql).id;
  const tagged = one(`SELECT t.id FROM tracks t WHERE ${untouched}
    AND EXISTS (SELECT 1 FROM taggings g WHERE g.taggable_type = 'Track' AND g.taggable_id = t.id) ORDER BY t.id LIMIT 1`);
  const moved = one(`SELECT t.id FROM tracks t WHERE ${untouched} AND t.id != ${tagged} ORDER BY t.id LIMIT 1`);
  const target = row<{ name: string; album: string }>(`SELECT a.name, b.title AS album FROM artists a
    JOIN albums b ON b.artist_id = a.id WHERE a.user_id = ${user} AND a.id NOT IN (${touchedArtists.join(", ")})
    AND b.id NOT IN (${touchedAlbums}) AND a.id != (SELECT artist_id FROM tracks WHERE id = ${moved})
    AND a.name GLOB '*[a-z]*' AND a.name NOT GLOB '*[^ -~]*' ORDER BY a.id LIMIT 1`);
  const hangsOff = (table: string) => `EXISTS (SELECT 1 FROM ${table} x WHERE x.track_id = t.id)`;
  const destroyed = one(`SELECT t.id FROM tracks t WHERE ${untouched} AND t.id NOT IN (${tagged}, ${moved})
    AND ${hangsOff("playlist_tracks")} AND ${hangsOff("play_histories")}
    AND EXISTS (SELECT 1 FROM favorites f WHERE f.favorable_type = 'Track' AND f.favorable_id = t.id)
    AND EXISTS (SELECT 1 FROM taggings g WHERE g.taggable_type = 'Track' AND g.taggable_id = t.id)
    AND EXISTS (SELECT 1 FROM active_storage_attachments a WHERE a.record_type = 'Track' AND a.record_id = t.id)
    ORDER BY t.id LIMIT 1`);
  const duplicated = (
    db
      .prepare(
        `SELECT t.id FROM tracks t WHERE ${untouched} AND t.id NOT IN (${tagged}, ${moved}, ${destroyed})
        AND (SELECT count(*) FROM active_storage_attachments a WHERE a.record_type = 'Track' AND a.record_id = t.id
          AND a.name = 'audio_file') > 1 ORDER BY t.id LIMIT 1`,
      )
      .all() as { id: number }[]
  ).map((found) => found.id);
  const album = db
    .prepare("SELECT id, artist_id FROM albums WHERE artist_id = ? AND title = ?")
    .get(albums.artist.id, albums.takenTitle) as { id: number; artist_id: number };
  const sequence = row<{ seq: number }>("SELECT seq FROM sqlite_sequence WHERE name = 'tracks'");
  return {
    album,
    tagged,
    moved,
    shouted: { name: target.name.replace(/[a-z]/g, (letter) => letter.toUpperCase()), album: target.album },
    capitalBeyondAscii: albums.capitalBeyondAscii,
    destroyed,
    duplicated,
    firstCreated: sequence.seq + 1,
  };
}

function trackCases(ids: TrackIds): WriteCase[] {
  const failure = { expect: "error" as const, compare: "status" as const };
  const created = ["tracks", "tracks_search"];
  const create = (what: string, body: unknown, extra: Partial<WriteCase> = {}) =>
    write(`rest/tracks create ${what}`, "POST", "/api/v1/tracks", created, { json: body, ...extra });
  const retagged = ["artists", "albums", "tracks", "tracks_search"];
  const update = (
    what: string,
    id: number,
    body: unknown,
    extra: Partial<WriteCase> = {},
    method: WriteCase["method"] = "PATCH",
  ) => write(`rest/tracks update ${what}`, method, `/api/v1/tracks/${id}`, retagged, { json: body, ...extra });
  const cascade = [
    "tracks",
    "playlists",
    "playlist_tracks",
    "play_histories",
    "favorites",
    "taggings",
    "active_storage_attachments",
    "active_storage_blobs",
    "tracks_search",
  ];
  const destroy = (what: string, id: number, expect: WriteCase["expect"] = "ok") =>
    write(`rest/tracks destroy ${what}`, "DELETE", `/api/v1/tracks/${id}`, cascade, { expect });
  const into = { artist_id: ids.album.artist_id, album_id: ids.album.id };
  return [
    create("from track params", { track: { title: "Parity Track", ...into } }),
    create("with each column cast", {
      track: {
        title: "Parity Cast",
        ...into,
        track_number: "3x",
        disc_number: " ",
        duration: "1.5e2x",
        bitrate: 1.9,
        file_format: "mp3",
        file_size: "abc",
        lyrics: true,
      },
    }),
    create("a NaN duration", { track: { title: "Parity NaN", ...into, duration: "NaN" } }),
    create("a -Infinity duration", { track: { title: "Parity Infinity", ...into, duration: "-Infinity" } }),
    create("a duration with underscores", { track: { title: "Parity Underscores", ...into, duration: "1_000.2_5" } }),
    create("flat", { title: "Parity Flat Track", ...into }),
    write("rest/tracks create from a form", "POST", "/api/v1/tracks", created, {
      form: true,
      params: {
        "track[title]": "Parity Form Track",
        "track[artist_id]": String(ids.album.artist_id),
        "track[album_id]": String(ids.album.id),
        "track[duration]": "2.5",
      },
    }),
    create("nothing but lyrics", { track: { lyrics: "x" } }, { expect: "error" }),
    create("a blank title", { track: { title: " ", ...into } }, { expect: "error" }),
    create("an empty track", { track: {} }, { expect: "error" }),
    create("no track", { other: 1 }, { expect: "error" }),
    create("a string for track", { track: "Parity" }, failure),
    create("a string for audio_file", { audio_file: "x", track: { title: "y" } }, failure),
    write("rest/tracks create a body that doesn't parse", "POST", "/api/v1/tracks", created, {
      raw: { text: "{", type: "application/json" },
      ...failure,
    }),
    update("a title and plain fields", ids.tagged, {
      track: {
        title: "Parity Retitled",
        track_number: "2",
        disc_number: 1.5,
        lyrics: "la",
        language: "en",
        content_rating: 5,
      },
    }),
    update("true for a year", ids.tagged, { track: { release_year: true } }),
    update("a year cleared", ids.tagged, { track: { release_year: null } }, {}, "PUT"),
    update("a null title", ids.tagged, { track: { title: null } }, { expect: "error" }),
    update("to a new artist", ids.tagged, { track: { artist_name: "Parity Track Artist" } }),
    update("to a new album, the artist name blank", ids.tagged, {
      track: { album_title: "Parity Track Album", artist_name: " " },
    }),
    // TrackRetagService hands find_or_create_named! the name unstripped, so the padded name finds nothing
    // and makes a new artist (AlbumSave strips first).
    update("to an artist's name, padded", ids.tagged, { track: { artist_name: ` ${ids.shouted.name} ` } }),
    update("to an artist and album that exist", ids.moved, {
      track: { artist_name: ids.shouted.name, album_title: ids.shouted.album },
    }),
    update(
      "to a name with capitals beyond ASCII",
      ids.moved,
      { track: { artist_name: ids.capitalBeyondAscii } },
      { expect: "error" },
    ),
    update("nothing new", ids.moved, { track: { artist_name: "", album_title: " ", language: null } }),
    update("the run's first track", ids.firstCreated, { track: { title: "Parity Track Renamed" } }),
    update("no track params", ids.moved, { other: 1 }, failure),
    update("an unknown track", 999999, { track: { title: "x" } }, { expect: "error" }),
    destroy("one with entries, plays, favorites, taggings and audio", ids.destroyed),
    ...ids.duplicated.map((id) => destroy("one with duplicate audio attachments", id)),
    destroy("one made in the run", ids.firstCreated),
    destroy("the same again", ids.firstCreated, "error"),
    destroy("an unknown one", 999999, "error"),
  ];
}

interface Earlier {
  artists: number[];
  albums: number[];
  tracks: number[];
  fixtures: { artists: ArtistIds; albums: AlbumIds; tracks: TrackIds };
}

interface MergeIds {
  folded: { target: number; source: number }; // a twin, and a moved album with the source's own and a guest's tracks
  covered: { target: number; source: number }; // the source credited on a third artist's album, and covers to take
  retitled: { album: number; title: string }; // the source's covered album, retitled to the target's coverless one
  albums: { coverless: number; covered: number; plain: [number, number] }; // album merges: one takes a cover
}

// Merge cases run last, on artists and albums no earlier case writes to, so the shapes they are picked
// for still hold when they run. Each pick throws unless the copy has the shape.
function mergeFixtures(db: DatabaseSync, user: number, earlier: Earlier): MergeIds {
  const all = (sql: string) => (db.prepare(sql).all() as { id: number }[]).map((row) => row.id);
  const { artists: avoided, albums: spared } = touchedSoFar(db, user, earlier);
  const free = `${avoided.join(", ")}`;
  const freeAlbum = (b: string) =>
    `${b}.user_id = ${user} AND ${b}.artist_id NOT IN (${free}) AND ${b}.id NOT IN (${spared.join(", ")})
    AND NOT EXISTS (SELECT 1 FROM tracks x WHERE x.album_id = ${b}.id AND x.artist_id IN (${free}))`;
  const twin = (target: string, source: string) =>
    `EXISTS (SELECT 1 FROM albums t JOIN albums s ON s.title = t.title WHERE t.artist_id = ${target} AND s.artist_id = ${source})`;
  const movedWith = (target: string, source: string, credit: string) =>
    `EXISTS (SELECT 1 FROM albums s JOIN tracks x ON x.album_id = s.id WHERE s.artist_id = ${source} AND ${credit}
      AND NOT EXISTS (SELECT 1 FROM albums t WHERE t.artist_id = ${target} AND t.title = s.title))`;
  const freeArtist = (a: string) =>
    `${a}.user_id = ${user} AND ${a}.id NOT IN (${free})
    AND NOT EXISTS (SELECT 1 FROM albums b WHERE b.artist_id = ${a}.id AND NOT (${freeAlbum("b")}))
    AND NOT EXISTS (SELECT 1 FROM tracks x JOIN albums b ON b.id = x.album_id WHERE x.artist_id = ${a}.id AND NOT (${freeAlbum("b")}))
    AND NOT EXISTS (SELECT 1 FROM favorites f WHERE f.favorable_type = 'Artist' AND f.favorable_id = ${a}.id)`;
  const folded = pair(
    db,
    `SELECT ta.id AS target, sa.id AS source FROM artists ta JOIN artists sa ON sa.id != ta.id
    WHERE ${freeArtist("ta")} AND ${freeArtist("sa")} AND ${twin("ta.id", "sa.id")}
      AND ${movedWith("ta.id", "sa.id", "x.artist_id = sa.id")}
      AND ${movedWith("ta.id", "sa.id", "x.artist_id NOT IN (sa.id, ta.id)")}
    ORDER BY (SELECT count(*) FROM tracks x WHERE x.artist_id = sa.id), ta.id LIMIT 1`,
    "a twin and a moved album with the source's own and a guest's tracks",
  );
  const used = [folded.target, folded.source];
  const coverless = `NOT EXISTS (SELECT 1 FROM active_storage_attachments c WHERE c.record_type = 'Album'
    AND c.record_id = b.id AND c.name = 'cover_image')`;
  const covered = pair(
    db,
    `SELECT ta.id AS target, sa.id AS source FROM artists ta JOIN artists sa ON sa.id != ta.id
    WHERE ${freeArtist("ta")} AND ${freeArtist("sa")} AND ta.id NOT IN (${used}) AND sa.id NOT IN (${used})
      AND EXISTS (SELECT 1 FROM albums b WHERE b.artist_id = ta.id AND ${coverless})
      AND EXISTS (SELECT 1 FROM albums b WHERE b.artist_id = sa.id AND NOT ${coverless})
      AND EXISTS (SELECT 1 FROM tracks x JOIN albums b ON b.id = x.album_id
        WHERE x.artist_id = sa.id AND b.artist_id NOT IN (sa.id, ta.id) AND ${freeAlbum("b")})
    ORDER BY ta.id, (SELECT count(*) FROM tracks x WHERE x.artist_id = sa.id) LIMIT 1`,
    "a coverless album under the target, and a source with a cover and a track on a third artist's album",
  );
  used.push(covered.target, covered.source);
  const retitled = db
    .prepare(
      `SELECT s.id AS album, (SELECT b.title FROM albums b WHERE b.artist_id = ${covered.target} AND ${coverless}
        ORDER BY b.id LIMIT 1) AS title FROM albums s WHERE s.artist_id = ${covered.source}
        AND EXISTS (SELECT 1 FROM active_storage_attachments c WHERE c.record_type = 'Album' AND c.record_id = s.id
          AND c.name = 'cover_image') ORDER BY s.id LIMIT 1`,
    )
    .get() as { album: number; title: string };
  const mergeable = (b: string) =>
    `${freeAlbum(b)} AND ${b}.artist_id NOT IN (${used}) AND NOT EXISTS (SELECT 1 FROM tracks x WHERE x.album_id = ${b}.id AND x.artist_id IN (${used}))`;
  const coverlessAlbum = all(
    `SELECT b.id FROM albums b WHERE ${mergeable("b")} AND ${coverless} ORDER BY b.id LIMIT 1`,
  );
  const coveredAlbums = all(`SELECT b.id FROM albums b WHERE ${mergeable("b")} AND NOT ${coverless}
    AND EXISTS (SELECT 1 FROM tracks x WHERE x.album_id = b.id) ORDER BY b.id LIMIT 3`);
  if (coverlessAlbum.length !== 1 || coveredAlbums.length !== 3)
    throw new Error("merge fixtures: the copy has no free coverless album, or fewer than three covered ones");
  return {
    folded,
    covered,
    retitled,
    albums: {
      coverless: coverlessAlbum[0]!,
      covered: coveredAlbums[0]!,
      plain: [coveredAlbums[1]!, coveredAlbums[2]!],
    },
  };
}

function pair(db: DatabaseSync, sql: string, shape: string) {
  const found = db.prepare(sql).get() as { target: number; source: number } | undefined;
  if (!found) throw new Error(`merge fixtures: no pair of free artists has ${shape}`);
  return found;
}

// The artists and albums an earlier case writes to, a step out: the artists on a touched album or credited
// on a touched track, and every album of a touched artist or holding a track it is credited on.
function touchedSoFar(db: DatabaseSync, user: number, earlier: Earlier) {
  const { artists, albums, tracks } = earlier.fixtures;
  const all = (sql: string) => (db.prepare(sql).all() as { id: number }[]).map((row) => row.id);
  const named = (name: string) =>
    all(`SELECT id FROM artists WHERE user_id = ${user} AND LOWER(name) = LOWER(${quote(name)})`);
  const trackIds = [tracks.tagged, tracks.moved, tracks.destroyed, ...tracks.duplicated, ...earlier.tracks];
  const albumIds = [albums.moved, albums.retitled, albums.destroyed, tracks.album.id, ...earlier.albums];
  const artistIds = [
    ...[artists.renamed.id, artists.everything, artists.duplicated, artists.guest, artists.host],
    ...[albums.artist.id, tracks.album.artist_id, ...earlier.artists],
    ...named(albums.shouted),
    ...named(tracks.shouted.name),
  ];
  const touchedArtists = [
    ...artistIds,
    ...all(`SELECT artist_id AS id FROM tracks WHERE id IN (${trackIds.join(", ")})`),
    ...all(`SELECT artist_id AS id FROM albums WHERE id IN (${albumIds.join(", ")})
      UNION SELECT artist_id FROM tracks WHERE album_id IN (${albumIds.join(", ")})
      UNION SELECT b.artist_id FROM albums b JOIN tracks t ON t.album_id = b.id WHERE t.id IN (${trackIds.join(", ")})`),
  ].join(", ");
  const touchedAlbums =
    all(`SELECT id FROM albums WHERE id IN (${albumIds.join(", ")}) OR artist_id IN (${touchedArtists})
    UNION SELECT album_id FROM tracks WHERE artist_id IN (${touchedArtists}) OR id IN (${trackIds.join(", ")})`);
  const reached = all(`SELECT artist_id AS id FROM albums WHERE id IN (${touchedAlbums.join(", ")})
    UNION SELECT artist_id FROM tracks WHERE album_id IN (${touchedAlbums.join(", ")})`);
  return { artists: [...new Set([...touchedArtists.split(", ").map(Number), ...reached])], albums: touchedAlbums };
}

const quote = (text: string) => `'${text.replaceAll("'", "''")}'`;

function mergeCases(ids: MergeIds): WriteCase[] {
  const failure = { expect: "error" as const, compare: "status" as const };
  const merged = [
    "artists",
    "albums",
    "tracks",
    "favorites",
    "playlists",
    "playlist_tracks",
    "play_histories",
    "taggings",
    "active_storage_attachments",
    "active_storage_blobs",
    "tracks_search",
  ];
  const artists = (what: string, survivor: number | string, extra: Partial<WriteCase>) =>
    write(`rest/artist merges ${what}`, "POST", `/api/v1/artists/${survivor}/merge`, merged, extra);
  const albums = (what: string, survivor: number | string, extra: Partial<WriteCase>) =>
    write(`rest/album merges ${what}`, "POST", `/api/v1/albums/${survivor}/merge`, merged, extra);
  const favorite = (what: string, id: number) =>
    write(`rest/artist merges setup: favorite ${what}`, "POST", "/api/v1/favorites", ["favorites"], {
      json: { favorable_type: "Artist", favorable_id: id },
    });
  const { folded, covered } = ids;
  return [
    favorite("the folded target", folded.target),
    favorite("the folded source", folded.source),
    artists("with a twin, a moved album and guests", folded.target, {
      params: { source_artist_id: String(folded.source) },
    }),
    artists("the same source again", folded.target, { json: { source_artist_id: folded.source }, expect: "error" }),
    write(
      "rest/artist merges setup: retitle a covered album",
      "PATCH",
      `/api/v1/albums/${ids.retitled.album}`,
      merged,
      {
        json: { album: { title: ids.retitled.title } },
      },
    ),
    favorite("the covered source", covered.source),
    artists("taking a cover, with a track on a third artist's album", covered.target, {
      json: { source_artist_id: covered.source },
    }),
    artists("into itself", covered.target, { json: { source_artist_id: covered.target }, expect: "error" }),
    artists("into itself by a string with junk", covered.target, {
      params: { source_artist_id: `${covered.target}abc` },
      expect: "error",
    }),
    artists("an unknown survivor", 999999, { params: { source_artist_id: String(covered.target) }, expect: "error" }),
    artists("no source", covered.target, { json: {}, expect: "error" }),
    artists("a hash for a source", covered.target, { json: { source_artist_id: { id: 1 } }, expect: "error" }),
    artists("a list with an unknown id", covered.target, {
      json: { source_artist_id: [covered.target, 999999] },
      expect: "error",
    }),
    artists("a list of found ids", covered.target, { json: { source_artist_id: [covered.target] }, ...failure }),
    artists("a body that doesn't parse", 999999, { raw: { text: "{", type: "application/json" }, ...failure }),
    albums("taking a cover", ids.albums.coverless, { json: { source_album_id: ids.albums.covered } }),
    albums("keeping its cover", ids.albums.plain[0], {
      form: true,
      params: { source_album_id: String(ids.albums.plain[1]) },
    }),
    albums("into itself", ids.albums.coverless, { json: { source_album_id: ids.albums.coverless }, expect: "error" }),
    albums("a source merged away", ids.albums.coverless, {
      json: { source_album_id: ids.albums.covered },
      expect: "error",
    }),
    albums("an unknown survivor", 999999, { json: { source_album_id: ids.albums.coverless }, expect: "error" }),
  ];
}

// The first bytes of each picture a cover may be, which is all Marcel reads, and a text file.
const PICTURES = {
  png: "iVBORw0KGgoAAAANSUhEUgECAw==",
  jpeg: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0]).toString("base64"),
  gif: Buffer.from("GIF89a\x01\x00\x01\x00").toString("base64"),
  webp: Buffer.from("RIFF\x1a\x00\x00\x00WEBPVP8 ").toString("base64"),
  text: Buffer.from("not a picture").toString("base64"),
};

function coverCases({ covered, coverless }: { covered: number[]; coverless: number[] }): WriteCase[] {
  const [replaced, refused, removed] = covered;
  const [first, second] = coverless;
  if (!removed || !second) throw new Error("the copy needs three albums with covers and two without");
  const tables = ["albums", "active_storage_attachments", "active_storage_blobs", "active_storage_variant_records"];
  const failure = { expect: "error" as const };
  const file = (kind: keyof typeof PICTURES, name: string, type: string) => ({
    files: { cover_image: { name, type, base64: PICTURES[kind] } },
  });
  const update = (what: string, id: number, extra: Partial<WriteCase>, method: WriteCase["method"] = "PUT") =>
    write(`rest/album covers update ${what}`, method, `/api/v1/albums/${id}/cover`, tables, extra);
  const destroy = (what: string, id: number, extra: Partial<WriteCase> = {}) =>
    write(`rest/album covers destroy ${what}`, "DELETE", `/api/v1/albums/${id}/cover`, tables, extra);
  return [
    update("replaces a cover with a PNG", replaced!, file("png", "front.png", "image/png")),
    update("gives a cover by PATCH", first!, file("jpeg", "front.jpg", "image/jpeg"), "PATCH"),
    update("judges a GIF by its bytes", replaced!, file("gif", "front.jpg", "image/jpeg")),
    update("decodes the file name", replaced!, file("png", "50%25 off.png", "image/png")),
    update("keeps a lone percent sign", replaced!, file("png", "100%.png", "image/png")),
    destroy("without a cover", second!),
    update("takes a WebP", second!, file("webp", "front.webp", "application/octet-stream")),
    update("refuses a text file", refused!, { ...file("text", "front.png", "image/png"), ...failure }),
    update("refuses no file", refused!, failure),
    update("refuses a plain value", refused!, { form: true, params: { cover_image: "front.png" }, ...failure }),
    update("an unknown album", 999999, { ...file("png", "front.png", "image/png"), ...failure }),
    destroy("removes a cover", removed!),
    destroy("removes a cover it just gave", first!),
    destroy("an unknown album", 999999, failure),
  ];
}

// Uploaded audio. Rails reads an upload's tags with WahWah, which the Worker leaves for the Mac, so
// these files are .aac, which WahWah refuses, or an MP3 that is all tag header.
const SOUNDS = {
  noise: Buffer.from("no magic here").toString("base64"),
  id3: Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0, ...new Array(20).fill(0)]).toString("base64"),
};

function uploadCases({ silent, playable }: { silent: number[]; playable: number }): WriteCase[] {
  const [first, second, third] = silent;
  if (!third) throw new Error("the copy needs three tracks without audio");
  const tables = ["tracks", "artists", "albums", "active_storage_attachments", "active_storage_blobs", "tracks_search"];
  const failure = { expect: "error" as const };
  const crash = { ...failure, compare: "status" as const };
  const sound = (kind: keyof typeof SOUNDS, name: string, type = "application/octet-stream") => ({
    files: { audio_file: { name, type, base64: SOUNDS[kind] } },
  });
  const audio = (what: string, id: number, extra: Partial<WriteCase>) =>
    write(`rest/track uploads audio ${what}`, "POST", `/api/v1/tracks/${id}/audio`, tables, extra);
  const create = (what: string, extra: Partial<WriteCase>) =>
    write(`rest/track uploads create ${what}`, "POST", "/api/v1/tracks", tables, extra);
  return [
    audio("attaches a file", first!, sound("noise", "Parity Sound.aac", "audio/mp3")),
    audio("attaches an MP3 that is all tag header", second!, sound("id3", "Parity Header.mp3")),
    audio("leaves a track that has audio", playable, sound("noise", "Parity Ignored.aac")),
    audio("refuses no file", first!, failure),
    audio("crashes on a plain value", third, { form: true, params: { audio_file: "x" }, ...crash }),
    audio("an unknown track", 999999, { ...sound("noise", "Parity.aac"), ...failure }),
    create("files an upload", sound("noise", "Parity Upload.aac")),
    create("keeps a declared type", sound("noise", "Parity Declared.aac", "audio/x-parity")),
    create("files a second upload under the same artist", sound("noise", "Parity Again.aac")),
    create("refuses a name that leaves no title", { ...sound("noise", ".aac"), ...failure }),
    create("crashes on a plain value", { form: true, params: { audio_file: "x" }, ...crash }),
    create("crashes on a signed id it didn't sign", { form: true, params: { signed_blob_id: "bogus" }, ...crash }),
  ];
}

function profileCases(): WriteCase[] {
  const update = (what: string, extra: Partial<WriteCase>, method: WriteCase["method"] = "PATCH") =>
    write(`rest/profile update ${what}`, method, "/api/v1/me", ["users"], extra);
  return [
    update("renames the user", { json: { name: "Parity Name" } }),
    update("renames by a form PUT", { form: true, params: { name: "Parity Form" } }, "PUT"),
    update("casts a number", { json: { name: 5 } }),
    update("ignores a list", { json: { name: ["x"] } }),
    update("ignores no name", { json: {} }),
    update("clears the name", { json: { name: null } }),
  ];
}

// A TV's code sign-in. Codes and secrets are random, so the answers mask them, and the claims check in
// with sign-ins seeded on both sides with known secrets.
function deviceSignInCases(user: number): WriteCase[] {
  const tables = ["device_sign_ins"];
  const masks: [RegExp, string][] = [
    [/"code":"[A-Z0-9]{4}-[A-Z0-9]{4}"/, '"code":"<code>"'],
    [/"secret":"[A-Za-z0-9_-]{43}"/, '"secret":"<secret>"'],
    [/"url":"http:\/\/[^/"]+\/link"/, '"url":"<link>"'],
    [/"url_with_code":"http:\/\/[^/"]+\/link\?code=[A-Z0-9-]+"/, '"url_with_code":"<link>"'],
  ];
  const seed = (secret: string, approvedBy: number | null, expiresAt: string) =>
    `INSERT INTO device_sign_ins (code, secret_digest, device_name, user_id, expires_at, created_at, updated_at)
     VALUES ('${secret.slice(-8).toUpperCase()}', '${createHash("sha256").update(secret).digest("hex")}', 'TV',
       ${approvedBy ?? "NULL"}, '${expiresAt}', '2026-01-01 00:00:00.000000', '2026-01-01 00:00:00.000000')`;
  const later = "2999-01-01 00:00:00.000000";
  const start = (what: string, extra: Partial<WriteCase>) =>
    write(`rest/device sign-ins start ${what}`, "POST", "/api/v1/device_sign_ins", tables, {
      auth: "none",
      masks,
      ...extra,
    });
  const claim = (what: string, secret: unknown, extra: Partial<WriteCase> = {}) =>
    write(`rest/device sign-ins claim ${what}`, "POST", "/api/v1/device_sign_in_claim", tables, {
      auth: "none",
      json: secret === undefined ? {} : { secret },
      ...extra,
    });
  const failure = { expect: "error" as const };
  return [
    start("with a name to squish", { json: { device_name: "  Parity   Den  " } }),
    start("without a name", { form: true, params: {} }),
    start("with a number for a name", { json: { device_name: 5 } }),
    claim("an unknown secret", "parity-unknown", failure),
    claim("no secret", undefined, failure),
    claim("a sign-in nobody approved", "parity-pending", { before: seed("parity-pending", null, later) }),
    claim("an approved sign-in", "parity-approved", { before: seed("parity-approved", user, later) }),
    claim("an approved sign-in again", "parity-approved", failure),
    claim("an expired sign-in", "parity-expired", {
      before: seed("parity-expired", user, "2026-01-01 00:10:00.000000"),
      ...failure,
    }),
  ];
}

// Imports from the YouTube the sink fakes (parity/youtube-fixtures.ts). Each case runs after the ones
// before it, so the second import of a playlist finds what the first filed.
function youtubeImportCases(user: number, playlist: number): WriteCase[] {
  const tables = [
    "tracks",
    "artists",
    "albums",
    "playlists",
    "playlist_tracks",
    "tracks_search",
    "active_storage_blobs",
    "active_storage_attachments",
  ];
  const list = (id: string) => `https://www.youtube.com/playlist?list=${id}`;
  const importing = (what: string, json: Record<string, unknown>, extra: Partial<WriteCase> = {}) =>
    write(`rest/youtube_imports ${what}`, "POST", "/api/v1/youtube_imports", tables, { json, ...extra });
  const failure = { expect: "error" as const };
  // Rails answers a crash with its HTML error page (deferred), so only the status and tables are compared.
  const crash = { ...failure, compare: "status" as const };
  const artist = (name: string) =>
    `INSERT INTO artists (name, category, user_id, created_at, updated_at)
     VALUES ('${name}', 'music', ${user}, '2026-01-01 00:00:00.000000', '2026-01-01 00:00:00.000000')`;
  return [
    importing("refuses a video URL", { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }, failure),
    importing("refuses no URL", {}, failure),
    importing("crashes on a number for a URL", { url: 5 }, crash),
    importing("refuses a playlist YouTube doesn't know", { url: list("PLparityUnknown") }, failure),
    importing("passes on YouTube's message", { url: list("PLparityQuota") }, failure),
    importing("names the status YouTube gives", { url: list("PLparitySilent") }, failure),
    importing("refuses an empty playlist", { url: list("PLparityEmpty") }, failure),
    importing("files a music playlist", { url: list("PLparityMix") }),
    importing("files it again", { url: list("PLparityMix") }),
    importing("into a playlist of the user's", { url: list("PLparityMix"), playlist_id: playlist }),
    importing("into no playlist for an unknown id", { url: list("PLparityMix"), playlist_id: 999999 }),
    importing("as music for another category", { url: list("PLparityMix"), category: "audiobook" }),
    importing("files a full-album rip with its cover", { url: list("PLparityRip") }),
    importing("files the rip again", { url: list("PLparityRip") }),
    importing("files an album whose thumbnail is gone", { url: list("PLparityRipless") }),
    importing("files a podcast", { url: list("PLparityShow"), category: "podcast" }),
    importing("files the podcast again into a named playlist", {
      url: list("PLparityShow"),
      category: "podcast",
      new_playlist_name: "Parity Commute",
    }),
    importing("finds an artist by its lower case", { url: list("PLparityLower") }, { before: artist("parity lower") }),
    importing(
      "stops at an artist name taken under another case",
      { url: list("PLparityTaken") },
      { before: artist("Parity Ünïcode"), ...crash },
    ),
  ];
}

interface SubsonicIds {
  user: number;
  tracks: number[];
  playlist: number;
  toShuffle: number; // a playlist of the copy no other case touches
  toDelete: number; // another
  album: number;
  artist: number;
  video: number;
}

// The Subsonic methods that change data. A repeated key goes in a form body as it is (raw), since Rails
// reads only its last value, and key[] is a list.
function subsonicWriteCases(ids: SubsonicIds): WriteCase[] {
  const tables = [
    "playlists",
    "playlist_tracks",
    "favorites",
    "play_histories",
    "video_playback_positions",
    "smart_playlist_shuffles",
  ];
  const [t1, t2, t3] = ids.tracks.map(String) as [string, string, string];
  const call = (method: string, what: string, extra: Partial<WriteCase>) =>
    write(`subsonic/write ${method} ${what}`, "GET", `/rest/${method}`, tables, extra);
  const params = (values: Record<string, string>) => ({ params: { f: "json", ...values } });
  const repeated = (pairs: [string, string][]) => ({
    method: "POST" as const,
    params: { f: "json" },
    raw: { text: new URLSearchParams(pairs).toString(), type: "application/x-www-form-urlencoded" },
  });
  const failure = { expect: "error" as const };
  const crash = { expect: "error" as const, compare: "status" as const };
  return [
    call("createPlaylist", "makes a playlist", params({ name: "Parity Subsonic" })),
    call("createPlaylist", "names one New Playlist", params({})),
    call("createPlaylist", "crashes on a blank name", { ...params({ name: " " }), ...crash }),
    call(
      "createPlaylist",
      "fills a new playlist from songId[]",
      repeated([
        ["name", "Parity Filled"],
        ["songId[]", t2],
        ["songId[]", t1],
      ]),
    ),
    call(
      "createPlaylist",
      "takes the last songId",
      repeated([
        ["name", "Parity Last"],
        ["songId", t1],
        ["songId", t3],
      ]),
    ),
    call(
      "createPlaylist",
      "renames and refills a playlist",
      params({ playlistId: String(ids.playlist), name: "Parity Renamed", songId: t3 }),
    ),
    call("createPlaylist", "keeps a playlist with nothing to change", params({ playlistId: String(ids.playlist) })),
    call("createPlaylist", "crashes at a song that doesn't exist", {
      ...repeated([
        ["playlistId", String(ids.playlist)],
        ["songId[]", t1],
        ["songId[]", "999999"],
        ["songId[]", t2],
      ]),
      ...crash,
    }),
    call("createPlaylist", "refuses a virtual playlist", {
      ...params({ playlistId: "favorites", name: "x" }),
      ...failure,
    }),
    call("deletePlaylist", "deletes a playlist", params({ id: String(ids.toDelete) })),
    call("deletePlaylist", "refuses a virtual playlist", { ...params({ id: "all" }), ...failure }),
    call("deletePlaylist", "refuses an unknown playlist", { ...params({ id: "999999" }), ...failure }),
    call("shufflePlaylist", "shuffles a stored playlist", {
      ...params({ id: String(ids.toShuffle) }),
      shuffles: ids.toShuffle,
      compare: "count",
    }),
    call("shufflePlaylist", "shuffles All Tracks", { ...params({ id: "all" }), compare: "count" }),
    call("shufflePlaylist", "shuffles Favorites", { ...params({ id: "favorites" }), compare: "count" }),
    call("shufflePlaylist", "asks for an id", { ...params({}), ...failure }),
    call("shufflePlaylist", "refuses an unknown playlist", { ...params({ id: "999999" }), ...failure }),
    call(
      "star",
      "stars a song, an album and an artist",
      params({ id: t1, albumId: String(ids.album), artistId: String(ids.artist) }),
    ),
    call("star", "leaves a star as it is", params({ id: t1 })),
    call(
      "star",
      "passes over ids that name nothing",
      repeated([
        ["id[]", "999999"],
        ["id[]", "abc"],
        ["id[]", t2],
      ]),
    ),
    call(
      "star",
      "takes the last id",
      repeated([
        ["id", t3],
        ["id", t2],
      ]),
    ),
    call("unstar", "unstars a song and an album", params({ id: t1, albumId: String(ids.album) })),
    call(
      "unstar",
      "unstars a list",
      repeated([
        ["id[]", t2],
        ["id[]", t3],
        ["artistId", String(ids.artist)],
      ]),
    ),
    call("scrobble", "records a play at a time", params({ id: t1, time: "1700000000123" })),
    call("scrobble", "records a play now", params({ id: t2 })),
    call("scrobble", "records nothing for now playing", params({ id: t2, submission: "false" })),
    call("scrobble", "records nothing for a blank submission", params({ id: t2, submission: "" })),
    call("scrobble", "refuses an unknown song", { ...params({ id: "999999" }), ...failure }),
    call("savePlaybackPosition", "saves a position", params({ id: String(ids.video), position: "61.5s" })),
    call("savePlaybackPosition", "moves it", params({ id: String(ids.video), position: "20" })),
    call("savePlaybackPosition", "leaves it where it is", params({ id: String(ids.video), position: "20.0" })),
    call("savePlaybackPosition", "crashes on a negative position", {
      ...params({ id: String(ids.video), position: "-1" }),
      ...crash,
    }),
    call("savePlaybackPosition", "refuses an unknown video", {
      ...params({ id: "999999", position: "1" }),
      ...failure,
    }),
  ];
}

// createFolder, updateFolder and deleteFolder. The folders made here get the ids after the copy's last
// (folderSeq), in the order these cases make them, so nothing before them in a run may make a folder.
function subsonicFolderCases(ids: { folderSeq: number; loose: number[]; filed: number; nested: number }): WriteCase[] {
  const tables = ["folders", "videos", "favorites", "active_storage_attachments"];
  const [v1, v2, v3, v4] = ids.loose.map(String) as [string, string, string, string];
  const [collection, season, show, , topSeason] = [1, 2, 3, 4, 5].map((n) => String(ids.folderSeq + n));
  const call = (method: string, what: string, extra: Partial<WriteCase>) =>
    write(`subsonic/folders ${method} ${what}`, "GET", `/rest/${method}`, tables, extra);
  const params = (values: Record<string, string>) => ({ params: { f: "json", ...values } });
  const repeated = (pairs: [string, string][]) => ({
    method: "POST" as const,
    params: { f: "json" },
    raw: { text: new URLSearchParams(pairs).toString(), type: "application/x-www-form-urlencoded" },
  });
  const failure = { expect: "error" as const };
  return [
    call(
      "createFolder",
      "makes a top-level folder",
      params({ name: "Parity Collection", description: "made over Subsonic" }),
    ),
    call("createFolder", "asks for a name", { ...params({ name: " " }), ...failure }),
    call("createFolder", "makes one inside another", params({ name: "Parity Season", parentId: collection! })),
    call("createFolder", "refuses a name its level has", {
      ...params({ name: "Parity Season", parentId: collection! }),
      ...failure,
    }),
    call("createFolder", "refuses an unknown parent", {
      ...params({ name: "Parity Orphan", parentId: "999999" }),
      ...failure,
    }),
    call(
      "createFolder",
      "files videos",
      repeated([
        ["name", "Parity Show"],
        ["videoId", v1],
        ["videoId", v2],
        ["videoId", v3],
      ]),
    ),
    call(
      "createFolder",
      "files bracketed videos",
      repeated([
        ["name", "Parity Brackets"],
        ["videoId[]", v4],
      ]),
    ),
    call("createFolder", "refuses a key sent plain and with brackets", {
      ...repeated([
        ["name", "Parity Mixed"],
        ["videoId", v1],
        ["videoId[]", v2],
      ]),
      compare: "status",
      expect: "error",
    }),
    call("createFolder", "makes nothing for an unknown video", {
      ...repeated([
        ["name", "Parity Nothing"],
        ["videoId", v1],
        ["videoId", "999999"],
      ]),
      ...failure,
    }),
    call("updateFolder", "renames", params({ id: show!, name: "Parity Show Renamed", description: "" })),
    call("updateFolder", "moves one inside another", params({ id: show!, parentId: collection! })),
    call("updateFolder", "refuses a move inside itself", {
      ...params({ id: collection!, parentId: season! }),
      ...failure,
    }),
    call("updateFolder", "refuses a blank name", { ...params({ id: collection!, name: "" }), ...failure }),
    call(
      "updateFolder",
      "adds and removes videos",
      repeated([
        ["id", show!],
        ["videoIdToAdd", v4],
        ["videoIdToRemove", v1],
        ["videoIdToRemove", String(ids.filed)],
      ]),
    ),
    call("updateFolder", "changes nothing for an unknown video", {
      ...repeated([
        ["id", show!],
        ["name", "Parity Never"],
        ["videoIdToAdd", "999999"],
      ]),
      ...failure,
    }),
    call("updateFolder", "moves one to the top level", params({ id: show!, parentId: "" })),
    call("updateFolder", "asks for an id", { ...params({ name: "x" }), ...failure }),
    call("updateFolder", "refuses an unknown folder", { ...params({ id: "999999", name: "x" }), ...failure }),
    call("createFolder", "makes a top-level twin of a season", params({ name: "Parity Season" })),
    call("deleteFolder", "refuses when a folder inside meets its twin", { ...params({ id: collection! }), ...failure }),
    call("deleteFolder", "deletes the twin", params({ id: topSeason! })),
    call("deleteFolder", "moves a folder's contents up", params({ id: collection! })),
    call("deleteFolder", "moves a nested folder's videos up", {
      ...params({ id: String(ids.nested) }),
      expect: "either",
    }),
    call("deleteFolder", "asks for an id", { ...params({}), ...failure }),
    call("deleteFolder", "refuses an unknown folder", { ...params({ id: "999999" }), ...failure }),
  ];
}

interface ImportedTrack {
  title: string;
  artist: string;
  album: string;
  track_number: number | null;
}

// /api/import: direct uploads, then the tracks rake library:push files from them, then playlists. Each
// server signs its own blob ids, so a track chains the signed id from the direct upload before it. Rails
// gives a track's cover to its album in a job its parity server never runs, so no case sends one; nor
// does any case start an upload in parts, which Rails' Disk storage refuses (Vitest covers both).
// videoSeq is the videos table's sequence before the run: the video cases predict the id each makes,
// so nothing before them in a run may make a video.
function importCases({
  silent,
  known,
  videoSeq,
}: {
  silent: ImportedTrack;
  known: ImportedTrack[];
  videoSeq: number;
}): WriteCase[] {
  const blobTables = ["active_storage_blobs"];
  const trackTables = [
    "tracks",
    "artists",
    "albums",
    "active_storage_attachments",
    "active_storage_blobs",
    "tracks_search",
    "playlists",
    "playlist_tracks",
    "favorites",
    "play_histories",
  ];
  const failure = { expect: "error" as const };
  const crash = { ...failure, compare: "status" as const };
  const uploaded = [
    [/"signed_id":"[^"]*"/, '"signed_id":"<signed>"'],
    [/"direct_upload":\{"url":"[^"]*","headers":\{[^}]*\}\}/, '"direct_upload":"<upload>"'],
  ] as [RegExp, string][];
  // A FLAC header, so attaching the file names it audio/flac whatever type the upload declared.
  const flac = Buffer.from([0x66, 0x4c, 0x61, 0x43, 0, 0, 0, 0x22, 1, 2, 3, 4]);
  const upload = (what: string, json: Record<string, unknown>, extra: Partial<WriteCase> = {}) =>
    write(`import/direct_uploads ${what}`, "POST", "/api/import/direct_uploads", blobTables, {
      json: { byte_size: flac.length, checksum: createHash("md5").update(flac).digest("base64"), ...json },
      masks: uploaded,
      upload: flac.toString("base64"),
      ...extra,
    });
  const track = (what: string, json: Record<string, unknown>, extra: Partial<WriteCase> = {}) =>
    write(`import/tracks ${what}`, "POST", "/api/import/tracks", trackTables, {
      json,
      chain: { from: "signed_id", param: "signed_blob_id" },
      ...extra,
    });
  const playlist = (what: string, extra: Partial<WriteCase>) =>
    write(`import/playlists ${what}`, "POST", "/api/import/playlists", ["playlists", "playlist_tracks"], extra);
  const named = (t: ImportedTrack) => ({ title: t.title, artist: t.artist, album: t.album });
  const shouted = (t: ImportedTrack) => ({
    title: t.title.toUpperCase(),
    artist: t.artist.toLowerCase(),
    album: t.album,
  });
  const noise = { name: "Parity Import.aac", type: "application/octet-stream", base64: SOUNDS.noise };
  // An MP4's ftyp box, so attaching it names it video/mp4.
  const mp4 = Buffer.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0, 1, 2, 3, 4]);
  const videoUpload = (what: string, filename: string) =>
    upload(
      what,
      {
        filename,
        content_type: "video/mp4",
        byte_size: mp4.length,
        checksum: createHash("md5").update(mp4).digest("base64"),
      },
      { upload: mp4.toString("base64") },
    );
  const videoTables = ["videos", "folders", "tags", "taggings", "active_storage_blobs", "active_storage_attachments"];
  const video = (what: string, json: Record<string, unknown>, extra: Partial<WriteCase> = {}) =>
    write(`import/videos ${what}`, "POST", "/api/import/videos", videoTables, {
      json,
      chain: { from: "signed_id", param: "signed_blob_id" },
      ...extra,
    });
  const srt = '1\r\n00:00:01,000 --> 00:00:02,000\r\n<font color="red">Parity</font> & <i>you</i>\r\n';
  const subtitle = (what: string, videoId: number, json: Record<string, unknown>, extra: Partial<WriteCase> = {}) =>
    write(`import/subtitles ${what}`, "POST", `/api/import/videos/${videoId}/subtitles`, ["video_subtitles"], {
      json,
      ...extra,
    });
  return [
    videoUpload("makes a blob for a movie", "Parity.Heat.1995.1080p.BluRay.mp4"),
    video("files a processing movie, titled and dated by its name", {}),
    videoUpload("makes a blob for an episode", "Parity s01e02.mkv"),
    video("files an episode in a new folder, with genres", {
      title: "Parity Pilot",
      folder_name: "Parity Show",
      season_number: 1,
      episode_number: 2,
      genres: ["Parity Comedy", " animated "],
    }),
    video("refuses a signed id it didn't sign", { signed_blob_id: "bogus" }, { chain: undefined, expect: "error" }),
    subtitle("files an SRT as WebVTT, labelled by its name", videoSeq + 1, {
      filename: "Parity.Heat.1995.1080p.BluRay.en.srt",
      content_base64: Buffer.from(srt).toString("base64"),
    }),
    subtitle("numbers a label the video has", videoSeq + 1, {
      filename: "Parity.Heat.1995.1080p.BluRay.en.srt",
      content_base64: Buffer.from(srt).toString("base64"),
    }),
    subtitle(
      "refuses a file with no cues",
      videoSeq + 1,
      {
        filename: "notes.srt",
        content_base64: Buffer.from("just words").toString("base64"),
      },
      failure,
    ),
    upload("makes a blob", { filename: "Parity Direct.flac", content_type: "audio/flac" }),
    track("files a direct upload with its details", {
      title: "Parity Imported",
      artist: "Parity Import Artist",
      album: "Parity Import Album",
      year: "2007",
      genre: "parity",
      track_number: "2",
      disc_number: "1",
      duration: "238.5",
      bitrate: 900,
      file_format: "flac",
    }),
    upload("makes a video's blob by default", { filename: "Parity Again.mp4" }),
    track("answers the track it has", {
      title: "Parity Imported",
      artist: "Parity Import Artist",
      album: "Parity Import Album",
      track_number: 2,
    }),
    upload("makes a blob to replace a track", { filename: "Parity Replace.flac" }),
    track("replaces a track that has no audio", {
      ...named(silent),
      track_number: silent.track_number === null ? null : String(silent.track_number),
    }),
    upload("makes a blob with nothing said", { filename: "Parity Unknown.mp3" }),
    track("files under Unknown Artist and Unknown Album", {}),
    upload("makes a blob for a blank title", { filename: "Parity Blank.mp3" }),
    track("refuses a blank title", { title: "" }, failure),
    upload("refuses a blank checksum", { filename: "Parity.mp4", checksum: "" }, { ...failure, upload: undefined }),
    upload("crashes without a file name", {}, { ...crash, upload: undefined }),
    upload("makes a blob it never receives", { filename: "Parity Lost.flac" }, { upload: undefined }),
    track("answers 503 for a file storage never received", { artist: "Parity Lost Artist" }, failure),
    upload("makes a blob for the REST API", { filename: "Parity Rest.flac", content_type: "audio/x-flac" }),
    write("import/rest tracks create files a direct upload", "POST", "/api/v1/tracks", trackTables, {
      json: { title: "Parity Rest", artist_name: "Parity Rest Artist", album_title: "Parity Rest Album" },
      chain: { from: "signed_id", param: "signed_blob_id" },
    }),
    upload("makes a blob the REST API never receives", { filename: "Parity Rest Lost.flac" }, { upload: undefined }),
    write(
      "import/rest tracks create answers 503 for a file storage never received",
      "POST",
      "/api/v1/tracks",
      trackTables,
      {
        json: { title: "Parity Rest Lost" },
        chain: { from: "signed_id", param: "signed_blob_id" },
        ...failure,
      },
    ),
    write("import/tracks asks for a file", "POST", "/api/import/tracks", trackTables, {
      json: { title: "x" },
      ...failure,
    }),
    write("import/tracks files an uploaded file, untagged", "POST", "/api/import/tracks", trackTables, {
      files: { audio_file: noise },
    }),
    write("import/tracks crashes on a signed id it didn't sign", "POST", "/api/import/tracks", trackTables, {
      json: { signed_blob_id: "bogus" },
      ...crash,
    }),
    playlist("matches tracks in any case", {
      json: {
        name: "Parity Import Playlist",
        tracks: [shouted(known[1]!), { title: "Parity Missing", artist: "Nobody" }, named(known[0]!)],
      },
    }),
    playlist("refuses a taken name", { json: { name: "Parity Import Playlist" }, expect: "error" }),
    playlist("asks for a name", { json: { name: " " }, ...failure }),
    playlist("reads one track as a hash", { json: { name: "Parity Import Hash", tracks: named(known[0]!) } }),
    playlist("reads a form post", {
      form: true,
      params: {
        name: "Parity Import Form",
        "tracks[][title]": known[1]!.title,
        "tracks[][artist]": known[1]!.artist,
        "tracks[][album]": known[1]!.album,
      },
    }),
    playlist("crashes on a track that isn't a hash, keeping what came before", {
      json: { name: "Parity Import Broken", tracks: [named(known[0]!), "Parity String"] },
      ...crash,
    }),
  ];
}
