import { listAlbums } from "./albums";
import { listArtists } from "./artists";
import { listPlaylists } from "./playlists";
import { songs } from "./songs";
import { everyVideo, listFolders } from "./videos";

const LIMITS = { tiles: 12, songs: 30 };

// SQLite's own lower(), which leaves letters beyond ASCII alone, as a match in SQL needs.
const lowered = (text: string) => text.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());

// Everything whose name holds every word, in any order. A song may match by its title, artist and album
// together. What starts with the search comes first.
export async function search(db: D1Database, userId: number, query: string) {
  const phrase = lowered(query).trim();
  const words = [...new Set(phrase.split(/\s+/).filter(Boolean))];
  if (words.length === 0) return { artists: [], albums: [], playlists: [], songs: [], folders: [], videos: [] };

  const [artists, albums, playlists, found, folders, videos] = await Promise.all([
    listArtists(db, userId),
    listAlbums(db, userId),
    listPlaylists(db, userId),
    matchingSongs(db, userId, phrase, words),
    listFolders(db, userId),
    everyVideo(db, userId),
  ]);
  const matching = <T extends Record<string, unknown>>(items: T[], name: keyof T) => {
    const hits = items.filter((item) => words.every((word) => lowered(String(item[name])).includes(word)));
    const starts = (item: T) => lowered(String(item[name])).startsWith(phrase);
    return hits.toSorted((a, b) => Number(starts(b)) - Number(starts(a))).slice(0, LIMITS.tiles);
  };
  return {
    artists: matching(artists, "name"),
    albums: matching(albums, "title"),
    playlists: matching(
      playlists.map((playlist) => ({ ...playlist })),
      "name",
    ),
    songs: found,
    folders: matching(folders, "name"),
    videos: matching(
      videos.map((video) => ({ ...video })),
      "title",
    ),
  };
}

// The words go in as one JSON list, so a long search never runs past D1's 100 parameters. instr() takes
// each as it is, where LIKE would read % and _, and D1 caps a LIKE pattern at 50 bytes.
const matchingSongs = (db: D1Database, userId: number, phrase: string, words: string[]) =>
  songs(
    db,
    `WHERE "tracks"."user_id" = ?1 AND NOT EXISTS (SELECT 1 FROM json_each(?2) WHERE
         instr(lower("tracks"."title" || ' ' || "artists"."name" || ' ' || "albums"."title"), "value") = 0)
     ORDER BY instr(lower("tracks"."title"), ?3) = 1 DESC,
       (SELECT COUNT(*) FROM "play_histories" WHERE "track_id" = "tracks"."id") DESC, "tracks"."title", "tracks"."id"
     LIMIT ${LIMITS.songs}`,
    userId,
    JSON.stringify(words),
    phrase,
  );
