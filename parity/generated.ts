// Parity cases made from the snapshot Rails runs on, so every id the apps could ask for is
// compared, not a hand-picked few.
import { DatabaseSync } from "node:sqlite";
import type { ParityCase } from "./requests.ts";

const PLAYABLE = `JOIN active_storage_attachments a
  ON a.record_type = 'Track' AND a.name = 'audio_file' AND a.record_id = tracks.id`;

function bothFormats(name: string, path: string, params: Record<string, string>): ParityCase[] {
  return [
    { name: `${name} json`, path, params: { ...params, f: "json" } },
    { name: `${name} xml`, path, params },
  ];
}

export function generatedCases(databasePath = "tmp/parity/rails.sqlite3"): ParityCase[] {
  const db = new DatabaseSync(databasePath, { readOnly: true });
  const ids = (sql: string) => (db.prepare(sql).all() as { id: number }[]).map((row) => String(row.id));
  const user = (db.prepare("SELECT user_id AS id FROM api_keys WHERE name = 'parity'").get() as { id: number }).id;

  const artists = ids(`SELECT id FROM artists WHERE user_id = ${user} ORDER BY id`);
  const albums = ids(`SELECT id FROM albums WHERE user_id = ${user} ORDER BY id`);
  const genres = (
    db.prepare(`SELECT DISTINCT genre FROM albums WHERE user_id = ${user} AND genre IS NOT NULL`).all() as {
      genre: string;
    }[]
  ).map((row) => row.genre);
  const songs = ids(`SELECT DISTINCT tracks.id FROM tracks ${PLAYABLE} WHERE tracks.user_id = ${user} AND (
      tracks.id % 20 = 0
      OR tracks.id IN (SELECT favorable_id FROM favorites WHERE favorable_type = 'Track')
      OR coalesce(tracks.file_format, '') NOT IN ('mp3')
      OR tracks.title GLOB '*[&<>"]*' OR tracks.title GLOB '*[^ -~]*')
    ORDER BY tracks.id`);
  const playlists = ids(`SELECT id FROM playlists WHERE user_id = ${user} ORDER BY id`);
  const videos = ids(`SELECT id FROM videos WHERE user_id = ${user} ORDER BY id`);
  const folders = ids(`SELECT id FROM folders WHERE user_id = ${user} ORDER BY id`);
  const subtitles = (
    db.prepare(`SELECT video_id, id FROM video_subtitles ORDER BY id`).all() as { video_id: number; id: number }[]
  ).map((row) => [String(row.video_id), String(row.id)] as const);
  const positions = ids(
    `SELECT video_id AS id FROM video_playback_positions WHERE user_id = ${user} ORDER BY video_id`,
  );
  const attached = (type: string, name: string, table: string) =>
    ids(`SELECT ${table}.id FROM ${table} WHERE ${table}.user_id = ${user} AND EXISTS (SELECT 1 FROM active_storage_attachments
      WHERE record_type = '${type}' AND name = '${name}' AND record_id = ${table}.id) ORDER BY ${table}.id`);
  const media = {
    twoAudioFiles: ids(`SELECT record_id AS id FROM active_storage_attachments WHERE record_type = 'Track'
      AND name = 'audio_file' GROUP BY record_id HAVING COUNT(*) > 1`),
    silent:
      ids(`SELECT id FROM tracks WHERE user_id = ${user} AND id NOT IN (SELECT record_id FROM active_storage_attachments
      WHERE record_type = 'Track' AND name = 'audio_file') ORDER BY id LIMIT 20`),
    covers: attached("Album", "cover_image", "albums"),
    files: attached("Video", "file", "videos"),
    thumbnails: attached("Video", "thumbnail", "videos"),
  };
  const allTracks = ids(`SELECT id FROM tracks WHERE user_id = ${user} ORDER BY id`);
  const count = (from: string) => (db.prepare(`SELECT count(*) AS n FROM ${from}`).get() as { n: number }).n;
  const favoriteCount = count(`favorites WHERE user_id = ${user}`);
  const playCount = count(`play_histories WHERE user_id = ${user}`);
  const playlistSizes = db
    .prepare(`SELECT id, playlist_tracks_count AS size FROM playlists WHERE user_id = ${user} ORDER BY id`)
    .all() as { id: number; size: number }[];
  const values = (sql: string) => (db.prepare(sql).all() as { v: string }[]).map((row) => row.v);
  const trackFilters = {
    genres:
      values(`SELECT tags.name AS v FROM tags JOIN taggings ON taggings.tag_id = tags.id AND taggings.taggable_type = 'Track'
      WHERE tags.tag_type = 'genre' GROUP BY tags.name ORDER BY count(*) DESC, tags.name LIMIT 40`),
    languages: values(
      `SELECT DISTINCT language AS v FROM tracks WHERE user_id = ${user} AND language IS NOT NULL ORDER BY v`,
    ),
  };
  const albumGenres = values(`SELECT genre AS v FROM albums WHERE user_id = ${user} AND genre IS NOT NULL
    GROUP BY genre ORDER BY count(*) DESC, genre LIMIT 8`);
  db.close();

  return [
    ...restArtistCases(artists),
    ...restAlbumCases(albums, artists),
    ...restTrackCases(allTracks, albums, artists, trackFilters, media),
    ...restPlaylistCases(playlistSizes),
    ...restLibraryCases(favoriteCount, playCount),
    ...restSearchCases(albumGenres, trackFilters.genres.slice(0, 8)),
    ...restStatsCases(),
    ...albumListCases(albums.length, genres),
    ...searchCases(),
    ...playlistCases(playlists),
    ...bothFormats("subsonic/getStarred2", "/rest/getStarred2", {}),
    ...videoCases(videos, folders, subtitles, positions),
    ...bothFormats("subsonic/getFolders", "/rest/getFolders", {}),
    ...folders.flatMap((id) => bothFormats(`subsonic/getFolder ${id}`, "/rest/getFolder", { id })),
    ...bothFormats("subsonic/getFolder with junk after the id", "/rest/getFolder", { id: `${folders[0]}abc` }),
    ...["abc", "", "999999"].map((id) => ({
      name: `subsonic/getFolder ${JSON.stringify(id)}`,
      path: "/rest/getFolder",
      params: { f: "json", id },
      expect: "error" as const,
    })),
    ...bothFormats("subsonic/getInternetRadioStations", "/rest/getInternetRadioStations", {}),
    ...mediaCases(songs, albums, videos, folders, media),
    ...artists.flatMap((id) => bothFormats(`subsonic/getArtist/${id}`, "/rest/getArtist", { id })),
    ...artists
      .filter((_, i) => i % 10 === 0)
      .flatMap((id) =>
        bothFormats(`subsonic/getArtist/${id} includeEmpty`, "/rest/getArtist", { id, includeEmpty: "true" }),
      ),
    ...albums.flatMap((id) => bothFormats(`subsonic/getAlbum/${id}`, "/rest/getAlbum", { id })),
    ...songs.flatMap((id) => bothFormats(`subsonic/getSong/${id}`, "/rest/getSong", { id })),
    ...[artists[0]!, albums[0]!, songs[0]!].flatMap((id, i): ParityCase[] => {
      const method = ["getArtist", "getAlbum", "getSong"][i]!;
      return [`${id}abc`, ` ${id}`, `${id}.0`].map((junk) => ({
        name: `subsonic/${method} id ${JSON.stringify(junk)}`,
        path: `/rest/${method}`,
        params: { id: junk, f: "json" },
      }));
    }),
    ...["getArtist", "getAlbum", "getSong"].flatMap((method): ParityCase[] => [
      { name: `subsonic/${method} no id`, path: `/rest/${method}`, params: { f: "json" }, expect: "error" },
      {
        name: `subsonic/${method} unknown id`,
        path: `/rest/${method}`,
        params: { id: "99999999" },
        expect: "error" as const,
      },
    ]),
  ];
}

const list = (name: string, params: Record<string, string>, extra: Partial<ParityCase> = {}): ParityCase => ({
  name: `subsonic/getAlbumList2 ${name} ${new URLSearchParams(params)}`,
  path: "/rest/getAlbumList2",
  params: { f: "json", ...params },
  ...extra,
});

// Every type swept whole in pages of 500, small windows across it (where the two-step LIMIT meets
// ties), every decade and genre, and junk sizes; each with and without includeEmpty.
function albumListCases(albumCount: number, genres: string[]): ParityCase[] {
  const cases: ParityCase[] = [];
  for (const includeEmpty of ["false", "true"]) {
    for (const type of ["newest", "alphabeticalByName", "alphabeticalByArtist", "bogus"]) {
      for (let offset = 0; offset < albumCount; offset += 500)
        cases.push(list("sweep", { type, includeEmpty, size: "500", offset: String(offset) }));
      for (let offset = 0; offset < albumCount; offset += Math.ceil(albumCount / 20))
        cases.push(list("window", { type, includeEmpty, size: "7", offset: String(offset) }));
      cases.push(
        list(
          "xml",
          { type, includeEmpty, size: "25", offset: "100" },
          { params: { type, includeEmpty, size: "25", offset: "100" } },
        ),
      );
    }
    for (let decade = 1950; decade <= 2020; decade += 10)
      cases.push(
        list("years", {
          type: "byYear",
          includeEmpty,
          size: "500",
          fromYear: String(decade),
          toYear: String(decade + 9),
        }),
      );
    cases.push(list("years reversed", { type: "byYear", includeEmpty, fromYear: "2000", toYear: "1990" }));
    for (const genre of genres) cases.push(list("genre", { type: "byGenre", includeEmpty, size: "500", genre }));
    cases.push(list("no genre", { type: "byGenre", includeEmpty, size: "500" }));
    cases.push(list("random", { type: "random", includeEmpty, size: "5" }, { compare: "count" }));
  }
  for (const size of ["0", "999", "-3", "abc", ""]) cases.push(list("junk size", { type: "newest", size }));
  for (const offset of ["-5", "abc", "99999"]) cases.push(list("junk offset", { type: "newest", offset }));
  for (const size of ["5", "500", "0", "abc"])
    cases.push({
      name: `subsonic/getRandomSongs size ${size}`,
      path: "/rest/getRandomSongs",
      params: { f: "json", size },
      compare: "count",
    });
  return cases;
}

// Words and letters, the empty query, LIKE's own wildcards, quotes, non-ASCII, case, and counts.
function searchCases(): ParityCase[] {
  const queries = [
    "love",
    "LOVE",
    "the",
    "a",
    "e",
    "s",
    "",
    "%",
    "_",
    "o_e",
    "é",
    "ö",
    "'",
    '"',
    "&",
    "live",
    "remix",
    "feat",
    "zzzz",
  ];
  const cases = queries.flatMap((query) =>
    bothFormats(`subsonic/search3 ${JSON.stringify(query)}`, "/rest/search3", { query }),
  );
  for (const count of ["-1", "0", "abc", "3", "500"])
    cases.push({
      name: `subsonic/search3 counts ${count}`,
      path: "/rest/search3",
      params: { f: "json", query: "love", artistCount: count, albumCount: count, songCount: count },
    });
  cases.push({ name: "subsonic/search3 no query", path: "/rest/search3", params: { f: "json" } });
  return cases;
}

// Every stored playlist, the three virtual ones (production holds a saved Shuffle of Favorites), and ids
// that name nothing: Rails casts them with to_i, or misses the virtual names by case.
function playlistCases(playlists: string[]): ParityCase[] {
  const cases = bothFormats("subsonic/getPlaylists", "/rest/getPlaylists", {});
  for (const id of [...playlists, "all", "podcasts", "favorites", ` ${playlists[0]}`, `${playlists[0]}abc`])
    cases.push(...bothFormats(`subsonic/getPlaylist ${JSON.stringify(id)}`, "/rest/getPlaylist", { id }));
  for (const id of ["All", "", "0", "999999"])
    cases.push({
      name: `subsonic/getPlaylist ${JSON.stringify(id)}`,
      path: "/rest/getPlaylist",
      params: { f: "json", id },
      expect: "error",
    });
  cases.push({ name: "subsonic/getPlaylist no id", path: "/rest/getPlaylist", params: { f: "json" }, expect: "error" });
  return cases;
}

// Every video, subtitle and saved position, the list narrowed by each folder and by words, and ids
// that name nothing.
function videoCases(
  videos: string[],
  folders: string[],
  subtitles: (readonly [string, string])[],
  positions: string[],
) {
  const cases = bothFormats("subsonic/getVideos", "/rest/getVideos", {});
  const filters: Record<string, string>[] = [
    ...folders.map((folderId) => ({ folderId })),
    { folderId: "abc" },
    { folderId: " " },
  ];
  filters.push({ folderId: `${folders[0]}abc` }, { query: "the" }, { query: "%" }, { query: "é" }, { query: "" });
  filters.push({ folderId: folders[0]!, query: "e" });
  for (const filter of filters)
    cases.push(...bothFormats(`subsonic/getVideos ${new URLSearchParams(filter)}`, "/rest/getVideos", filter));
  for (const id of videos) cases.push(...bothFormats(`subsonic/getVideo ${id}`, "/rest/getVideo", { id }));
  for (const [videoId, id] of subtitles)
    cases.push({
      name: `subsonic/getVideoSubtitle ${videoId}/${id}`,
      path: "/rest/getVideoSubtitle",
      params: { videoId, id },
    });
  const other = subtitles.find(([videoId]) => videoId !== subtitles[0]![0])!;
  cases.push({
    name: "subsonic/getVideoSubtitle another video's",
    path: "/rest/getVideoSubtitle",
    params: { f: "json", videoId: subtitles[0]![0], id: other[1] },
    expect: "error",
  });
  for (const id of [...positions, ...videos.slice(0, 10)])
    cases.push(...bothFormats(`subsonic/getPlaybackPosition ${id}`, "/rest/getPlaybackPosition", { id }));
  for (const method of ["getVideo", "getPlaybackPosition"])
    for (const id of ["999999", "abc"])
      cases.push({
        name: `subsonic/${method} ${id}`,
        path: `/rest/${method}`,
        params: { f: "json", id },
        expect: "error",
      });
  return cases;
}

type Media = { twoAudioFiles: string[]; silent: string[]; covers: string[]; files: string[]; thumbnails: string[] };

// Every redirect must name the same stored file as Rails' does; every refusal must match exactly.
function mediaCases(
  songs: string[],
  albums: string[],
  videos: string[],
  folders: string[],
  media: Media,
): ParityCase[] {
  const blob = (method: string, params: Record<string, string>, expect: ParityCase["expect"] = "ok"): ParityCase => ({
    name: `subsonic/${method} ${new URLSearchParams(params)}`,
    path: `/rest/${method}`,
    params,
    compare: "blob",
    expect,
  });
  const covered = new Set(media.covers);
  const thumbnailed = new Set(media.thumbnails);
  const filed = new Set(media.files);
  return [
    ...[...songs.filter((_, i) => i % 5 === 0), ...media.twoAudioFiles].map((id) => blob("stream", { id })),
    ...songs.slice(0, 10).map((id) => blob("download", { id })),
    ...media.silent.map((id) => blob("stream", { id, f: "json" }, "error")),
    ...albums.map((id) =>
      blob("getCoverArt", { id: `${id}-1700000000`, size: "300" }, covered.has(id) ? "ok" : "error"),
    ),
    ...videos.map((id) => blob("videoStream", { id, f: "json" }, filed.has(id) ? "ok" : "error")),
    ...videos.map((id) => blob("getVideoThumbnail", { id }, thumbnailed.has(id) ? "ok" : "error")),
    ...videos
      .slice(0, 20)
      .map((id) => blob("getVideoThumbnail", { id, size: "300" }, thumbnailed.has(id) ? "ok" : "error")),
    // Whether a folder has a picture depends on everything inside it, so Rails may answer either way.
    ...folders.map((id) => blob("getFolderCover", { id }, "either")),
    ...["999999", "abc"].map((id) => blob("getFolderCover", { id }, "error")),
  ];
}

type Params = Record<string, string>;

const ARTIST_COLUMNS = [
  "id",
  "name",
  "image_url",
  "created_at",
  "updated_at",
  "category",
  "user_id",
  "apple_music_storefront",
  "musicbrainz_artist_id",
];

// GET /api/v1/artists in every sort and the paging edges, and every artist's own page.
function restArtistCases(artists: string[]): ParityCase[] {
  const index = (params: Record<string, string>): ParityCase => ({
    name: `rest/artists index ${new URLSearchParams(params)}`,
    path: "/api/v1/artists",
    params,
  });
  const show = (id: string, expect: "ok" | "error" = "ok"): ParityCase => ({
    name: `rest/artists show ${id}`,
    path: `/api/v1/artists/${id}`,
    expect,
  });
  return [
    ...([{}, { page: "2" }, { page: "0" }, { page: "abc" }, { page: "9999" }, { per_page: "500" }] as Params[]).map(
      index,
    ),
    ...(
      [
        { per_page: "3", page: "2.7" },
        { per_page: "100", page: "21" },
        { sort: "bogus", direction: "sideways" },
      ] as Params[]
    ).map(index),
    ...ARTIST_COLUMNS.flatMap((sort) =>
      ["asc", "desc"].map((direction) => index({ sort, direction, per_page: "100" })),
    ),
    ...["a", "THE", "zzz", "%", "_", " ", "o'"].map((q) => index({ q, per_page: "100" })),
    ...["music", "podcast", "bogus", ""].map((category) => index({ category, per_page: "100" })),
    index({ q: "a", category: "podcast", sort: "name", direction: "asc" }),
    ...artists.map((id) => show(id)),
    show(`${artists[0]}abc`),
    ...["999999", "abc"].map((id) => show(id, "error")),
  ];
}

const ALBUM_COLUMNS = [
  "id",
  "title",
  "artist_id",
  "year",
  "genre",
  "created_at",
  "updated_at",
  "youtube_playlist_url",
  "user_id",
  "musicbrainz_release_id",
];

// GET /api/v1/albums in every sort, filtered by title and artist, and every album's own page.
function restAlbumCases(albums: string[], artists: string[]): ParityCase[] {
  const index = (params: Params): ParityCase => ({
    name: `rest/albums index ${new URLSearchParams(params)}`,
    path: "/api/v1/albums",
    params,
  });
  const show = (id: string, expect: "ok" | "error" = "ok"): ParityCase => ({
    name: `rest/albums show ${id}`,
    path: `/api/v1/albums/${id}`,
    expect,
  });
  const someArtists = artists.filter((_, i) => i % 50 === 0);
  return [
    ...([{}, { page: "3" }, { page: "-1" }, { page: "99999" }, { per_page: "100", page: "2" }] as Params[]).map(index),
    ...ALBUM_COLUMNS.flatMap((sort) => ["asc", "desc"].map((direction) => index({ sort, direction, per_page: "100" }))),
    ...["a", "LOVE", "zzz", "%", "_", "'"].map((q) => index({ q, per_page: "100" })),
    ...someArtists.map((artist_id) => index({ artist_id, sort: "title", direction: "asc" })),
    ...["abc", `${someArtists[0]}abc`, "999999", ""].map((artist_id) => index({ artist_id })),
    ...albums.map((id) => show(id)),
    show(`${albums[0]}abc`),
    ...["999999", "abc"].map((id) => show(id, "error")),
  ];
}

const TRACK_COLUMNS = [
  "id",
  "title",
  "album_id",
  "artist_id",
  "track_number",
  "disc_number",
  "duration",
  "file_format",
  "file_size",
  "bitrate",
  "created_at",
  "updated_at",
  "youtube_video_id",
  "lyrics",
  "download_status",
  "download_error",
  "user_id",
  "apple_music_id",
  "isrc",
  "content_rating",
  "language",
  "release_year",
  "enrichment_status",
  "enriched_at",
  "musicbrainz_recording_id",
  "musicbrainz_enrichment_status",
  "musicbrainz_enriched_at",
  "loudness_lufs",
  "loudness_gain_db",
];

// GET /api/v1/tracks in every sort and filter, every track's own page, and streams for a fifth of
// them plus every track with two audio files or none.
function restTrackCases(
  tracks: string[],
  albums: string[],
  artists: string[],
  filters: { genres: string[]; languages: string[] },
  media: Media,
): ParityCase[] {
  const index = (params: Params): ParityCase => ({
    name: `rest/tracks index ${new URLSearchParams(params)}`,
    path: "/api/v1/tracks",
    params,
  });
  const at = (path: string, name: string, expect: ParityCase["expect"] = "ok"): ParityCase => ({
    name: `rest/tracks ${name}`,
    path,
    expect,
  });
  const words = ["love", "THE", "a", "dark night", "re mix", "zzzz", '"', "(x)", "lo*", "é", "don't", "-", ":"];
  return [
    ...([{}, { page: "4" }, { page: "0" }, { page: "999999" }, { per_page: "100", page: "7" }] as Params[]).map(index),
    ...TRACK_COLUMNS.flatMap((sort) => ["asc", "desc"].map((direction) => index({ sort, direction, per_page: "100" }))),
    ...words.map((q) => index({ q, per_page: "100" })),
    ...filters.genres.flatMap((genre) => [index({ genre, per_page: "100" }), index({ genre: genre.toUpperCase() })]),
    index({ genre: "no-such-genre" }),
    ...filters.languages.map((language) => index({ language, per_page: "100" })),
    ...["1960", "1970s", "1980", "1990", "2000", "2010", "2020", "abc", ""].map((decade) =>
      index({ decade, per_page: "100" }),
    ),
    ...albums.filter((_, i) => i % 100 === 0).map((album_id) => index({ album_id, sort: "title", direction: "asc" })),
    ...artists.filter((_, i) => i % 100 === 0).map((artist_id) => index({ artist_id, per_page: "100" })),
    index({ album_id: "abc" }),
    index({ q: "love", genre: filters.genres[0] ?? "rock", decade: "1990", sort: "title", direction: "asc" }),
    ...tracks.map((id) => at(`/api/v1/tracks/${id}`, `show ${id}`)),
    at(`/api/v1/tracks/${tracks[0]}abc`, `show ${tracks[0]}abc`),
    ...["999999", "abc"].map((id) => at(`/api/v1/tracks/${id}`, `show ${id}`, "error")),
    ...[...tracks.filter((_, i) => i % 5 === 0), ...media.twoAudioFiles].map((id) =>
      at(`/api/v1/tracks/${id}/stream`, `stream ${id}`, "either"),
    ),
    ...media.silent.map((id) => at(`/api/v1/tracks/${id}/stream`, `stream ${id}`, "error")),
  ];
}

const PLAYLIST_COLUMNS = ["id", "name", "user_id", "created_at", "updated_at", "playlist_tracks_count"];

// GET /api/v1/playlists in every sort, and every playlist's entries, a page of 100 at a time, with the
// paging edges on the largest.
function restPlaylistCases(playlists: { id: number; size: number }[]): ParityCase[] {
  const index = (params: Params): ParityCase => ({
    name: `rest/playlists index ${new URLSearchParams(params)}`,
    path: "/api/v1/playlists",
    params,
  });
  const show = (id: number | string, params: Params = {}, expect: ParityCase["expect"] = "ok"): ParityCase => ({
    name: `rest/playlists show ${id} ${new URLSearchParams(params)}`,
    path: `/api/v1/playlists/${id}`,
    params,
    expect,
  });
  const largest = playlists.reduce((a, b) => (b.size > a.size ? b : a), playlists[0]!);
  return [
    ...([{}, { page: "0" }, { page: "2", per_page: "10" }, { page: "999999" }] as Params[]).map(index),
    ...PLAYLIST_COLUMNS.flatMap((sort) =>
      ["asc", "desc"].map((direction) => index({ sort, direction, per_page: "100" })),
    ),
    ...["a", "Mix", "zzzz", "%", "_", "'", " ", "é"].map((q) => index({ q, per_page: "100" })),
    ...playlists.flatMap(({ id, size }) => [
      show(id),
      ...Array.from({ length: Math.ceil(size / 100) }, (_, i) => show(id, { per_page: "100", page: String(i + 1) })),
    ]),
    ...(
      [
        { page: "2" },
        { page: "-1" },
        { page: String(Math.ceil(largest.size / 50)) },
        { page: "999" },
        { per_page: "500" },
        { per_page: "7", page: "3" },
      ] as Params[]
    ).map((params) => show(largest.id, params)),
    ...(["0", "abc", ""] as const).map((per_page) => ({
      ...show(largest.id, { per_page }, "error"),
      compare: "status" as const,
    })),
    show(`${largest.id}abc`),
    show("999999", {}, "error"),
    show("abc", {}, "error"),
  ];
}

// GET /api/v1/favorites, /api/v1/play_histories and /api/v1/tags: every favorite and play, 100 a page,
// each favorite type and junk ones, and the tag filters.
function restLibraryCases(favorites: number, plays: number): ParityCase[] {
  const at = (path: string, params: Params = {}): ParityCase => ({
    name: `rest/${path} ${new URLSearchParams(params)}`,
    path: `/api/v1/${path}`,
    params,
  });
  const everyPage = (path: string, total: number) =>
    Array.from({ length: Math.ceil(total / 100) + 1 }, (_, i) => at(path, { per_page: "100", page: String(i + 1) }));
  const edges: Params[] = [{}, { page: "0" }, { page: "2" }, { page: "999999" }, { per_page: "7", page: "3" }];
  return [
    ...edges.map((params) => at("favorites", params)),
    ...everyPage("favorites", favorites),
    ...["Track", "Album", "Artist", "InternetRadioStation", "track", "", " "].map((type) =>
      at("favorites", { type, per_page: "100" }),
    ),
    ...edges.map((params) => at("play_histories", params)),
    ...everyPage("play_histories", plays),
    at("tags"),
    ...["genre", "mood", "", "Genre"].map((type) => at("tags", { type })),
    ...["r", "ro", "Ro", "hip", "%", "_", "'", "é", "zzzz", " "].map((q) => at("tags", { q })),
    at("tags", { q: "a", type: "genre" }),
  ];
}

// GET /api/v1/track_metadata, and GET /api/v1/search with each option alone and the join shapes
// SearchService builds. Its statements have no ORDER BY, so these hold the rows a LIMIT keeps too.
function restSearchCases(albumGenres: string[], tags: string[]): ParityCase[] {
  const find = (params: Params, expect: ParityCase["expect"] = "ok"): ParityCase => ({
    name: `rest/search ${new URLSearchParams(params)}`,
    path: "/api/v1/search",
    params,
    expect,
  });
  const words = ["a", "e", "lo", "the", "love", "x", "%", "_", "'", "é", "zzzz", "dark night", "Mix", "1", " a"];
  return [
    { name: "rest/track_metadata", path: "/api/v1/track_metadata" },
    ...([{}, { q: "" }, { q: " " }, { limit: "5" }] as Params[]).map((params) => find(params, "error")),
    ...words.flatMap((q) => [find({ q }), find({ q, limit: "50" }), find({ q, category: "music" })]),
    ...["a", "lo", "love"].map((q) => find({ q, limit: "-1" })),
    ...["0", "abc", "500", "-5", "", "3"].map((limit) => find({ q: "e", limit })),
    ...["track, album", "artist", "song", "", " ", "track,,artist", "TRACK"].map((types) => find({ q: "e", types })),
    ...["music", "podcast", "junk", ""].map((category) => find({ q: "e", category, limit: "50" })),
    ...albumGenres.flatMap((genre) => [
      find({ q: "e", genre, limit: "50" }),
      find({ q: "a", genre, category: "music", year_from: "1990", limit: "50" }),
    ]),
    ...(
      [
        { year_from: "2000" },
        { year_to: "1999" },
        { year_from: "1980", year_to: "1989" },
        { year_from: "" },
        { year_to: "abc" },
        { year_from: "2010", category: "podcast" },
      ] as Params[]
    ).map((years) => find({ q: "e", limit: "50", ...years })),
    ...["1", "true", "0"].map((favorites_only) => find({ q: "e", favorites_only, limit: "50" })),
    find({ q: "a", favorites_only: "1", category: "music", genre: albumGenres[0] ?? "Rock" }),
    ...[...tags, tags.slice(0, 3).join(","), " , ", ",", tags[0]?.toUpperCase() ?? "ROCK"].map((tag) =>
      find({ q: "e", tags: tag, limit: "50" }),
    ),
    find({ q: "e", tags: tags[0] ?? "rock", category: "music", genre: albumGenres[0] ?? "Rock", limit: "50" }),
  ];
}

// GET /api/v1/stats in each time range, and the ones it refuses. The ranges end now on both servers.
function restStatsCases(): ParityCase[] {
  const stats = (params: Params, expect: ParityCase["expect"] = "ok"): ParityCase => ({
    name: `rest/stats ${new URLSearchParams(params)}`,
    path: "/api/v1/stats",
    params,
    expect,
  });
  return [
    stats({}),
    ...["week", "month", "year", "all_time"].map((time_range) => stats({ time_range })),
    ...["day", "", "Month", "all time"].map((time_range) => stats({ time_range }, "error")),
  ];
}
