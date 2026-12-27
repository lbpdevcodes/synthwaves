import { queryOptions, useQueryClient } from "@tanstack/react-query";
import { getJson } from "./api";
import { usePlayer } from "./player/player";
import { playFrom, shuffle, type ListedTrack } from "./player/queue";

// What the Worker's /web routes answer (src/web/), and how each is read and kept.
export interface ListedPlaylist {
  id: number | "favorites";
  name: string;
  tracks_count: number;
  cover_ids: number[];
  last_played_at: string | null;
}

export interface Playlist {
  id: number | "favorites";
  name: string;
  tracks: ListedTrack[];
}

export interface ListedArtist {
  id: number;
  name: string;
  category: "music" | "podcast";
  songs_count: number;
  plays_count: number;
  cover_id: number | null;
}

export interface ListedAlbum {
  id: number;
  title: string;
  artist: string;
  artist_id: number;
  year: number | null;
  songs_count: number;
  added_at: string;
  cover_id: number | null;
}

export interface Artist extends Pick<ListedArtist, "id" | "name" | "category"> {
  songs: ListedTrack[];
  albums: ListedAlbum[];
}

export interface Album extends Omit<ListedAlbum, "songs_count" | "added_at"> {
  songs: ListedTrack[];
}

export const playlistsQuery = queryOptions({
  queryKey: ["playlists"],
  queryFn: async () => (await getJson<{ playlists: ListedPlaylist[] }>("/web/playlists")).playlists,
});

export const playlistQuery = (id: number | string) =>
  queryOptions({ queryKey: ["playlist", String(id)], queryFn: () => getJson<Playlist>(`/web/playlists/${id}`) });

export const artistsQuery = queryOptions({
  queryKey: ["artists"],
  queryFn: async () => (await getJson<{ artists: ListedArtist[] }>("/web/artists")).artists,
});

export const artistQuery = (id: number | string) =>
  queryOptions({ queryKey: ["artist", String(id)], queryFn: () => getJson<Artist>(`/web/artists/${id}`) });

export const albumsQuery = queryOptions({
  queryKey: ["albums"],
  queryFn: async () => (await getJson<{ albums: ListedAlbum[] }>("/web/albums")).albums,
});

export const albumQuery = (id: number | string) =>
  queryOptions({ queryKey: ["album", String(id)], queryFn: () => getJson<Album>(`/web/albums/${id}`) });

export interface VideoEntry {
  id: number;
  title: string;
  year: number | null;
  duration: number | null;
  season: number | null;
  episode: number | null;
  folder_name: string | null;
  position: number;
  finished: boolean;
  watched_at: string | null;
  cover_id: number | null;
}

export interface Folder {
  id: number;
  name: string;
  kind: "show" | "collection";
  videos_count: number;
  cover_id: number | null;
}

export interface Videos {
  continuing: VideoEntry[];
  folders: Folder[];
  movies: VideoEntry[];
}

export interface Show {
  id: number;
  name: string;
  videos: VideoEntry[];
}

export interface Subtitle {
  id: number;
  label: string;
  language: string | null;
}

export interface Video extends VideoEntry {
  folder: { id: number; name: string } | null;
  subtitles: Subtitle[];
  next: VideoEntry | null;
}

export interface Home {
  recent_songs: ListedTrack[];
  top_songs: ListedTrack[];
  continuing: VideoEntry[];
}

export interface Found {
  artists: ListedArtist[];
  albums: ListedAlbum[];
  playlists: ListedPlaylist[];
  songs: ListedTrack[];
  folders: Folder[];
  videos: VideoEntry[];
}

// Read again on each visit home, since playing changes it.
export const homeQuery = queryOptions({
  queryKey: ["home"],
  queryFn: () => getJson<Home>("/web/home"),
  staleTime: 0,
});

export const searchQuery = (search: string) =>
  queryOptions({
    queryKey: ["search", search],
    queryFn: ({ signal }) => getJson<Found>(`/web/search?q=${encodeURIComponent(search)}`, signal),
  });

export const videosQuery = queryOptions({ queryKey: ["videos"], queryFn: () => getJson<Videos>("/web/videos") });

export const showQuery = (id: number | string) =>
  queryOptions({ queryKey: ["show", String(id)], queryFn: () => getJson<Show>(`/web/shows/${id}`) });

// Never kept: it says where to start, which watching changes.
export const videoQuery = (id: number | string) =>
  queryOptions({
    queryKey: ["video", String(id)],
    queryFn: () => getJson<Video>(`/web/videos/${id}`),
    staleTime: Infinity,
    gcTime: 0,
  });

// 500 songs from the whole library, picked again each time.
export const shuffledLibrary = queryOptions({
  queryKey: ["shuffle"],
  queryFn: async () => (await getJson<{ songs: ListedTrack[] }>("/web/shuffle")).songs,
  staleTime: 0,
});

// Playing a list of songs from its first playable one, or mixed.
export function usePlaySongs() {
  const player = usePlayer();
  const start = (queue: ReturnType<typeof shuffle>) => queue && player.play(queue);
  return {
    inOrder: (songs: ListedTrack[]) =>
      start(
        playFrom(
          songs,
          songs.findIndex((song) => song.has_audio),
        ),
      ),
    mixed: (songs: ListedTrack[]) => start(shuffle(songs)),
  };
}

// Playing something from its tile, reading its songs first.
export function usePlayFromTile() {
  const queryClient = useQueryClient();
  const play = usePlaySongs();
  const start = (songs: Promise<ListedTrack[]>) => void songs.then(play.inOrder, () => undefined);
  return {
    playlist: (id: ListedPlaylist["id"]) =>
      start(queryClient.fetchQuery(playlistQuery(id)).then(({ tracks }) => tracks)),
    artist: (id: number) => start(queryClient.fetchQuery(artistQuery(id)).then(({ songs }) => songs)),
    album: (id: number) => start(queryClient.fetchQuery(albumQuery(id)).then(({ songs }) => songs)),
  };
}
