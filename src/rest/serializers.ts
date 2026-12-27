import { iso8601Millis } from "../lib/rails-time";

// The Blueprinter views the REST API answers with. Blueprinter writes the identifier, then every
// other field sorted by name.

export interface ArtistRow {
  id: number;
  name: string;
  category: string;
  image_url: string | null;
  created_at: string;
}

export interface AlbumRow {
  id: number;
  title: string;
  artist_id: number;
  year: number | null;
  genre: string | null;
  created_at: string;
}

export interface TrackRow {
  id: number;
  title: string;
  album_id: number;
  artist_id: number;
  bitrate: number | null;
  content_rating: string | null;
  created_at: string;
  file_size: number | null;
  language: string | null;
  lyrics: string | null;
  release_year: number | null;
  track_number: number | null;
  disc_number: number | null;
  duration: number | null;
  file_format: string | null;
  youtube_video_id: string | null;
  download_status: string | null;
}

// ArtistSerializer view :full.
export const artistFull = (artist: ArtistRow, counts: { albums: number; tracks: number }) => ({
  id: artist.id,
  albums_count: counts.albums,
  category: artist.category,
  created_at: iso8601Millis(artist.created_at),
  image_url: artist.image_url,
  name: artist.name,
  tracks_count: counts.tracks,
});

// AlbumSerializer view :summary.
export const albumSummary = (album: AlbumRow, tracksCount: number, coverImageUrl: string | null) => ({
  id: album.id,
  cover_image_url: coverImageUrl,
  genre: album.genre,
  title: album.title,
  tracks_count: tracksCount,
  year: album.year,
});

// AlbumSerializer view :full: the summary, with the artist (its :ref view) and created_at.
export const albumFull = (
  album: AlbumRow,
  artist: { id: number; name: string },
  tracksCount: number,
  coverImageUrl: string | null,
) => ({
  id: album.id,
  artist: { id: artist.id, name: artist.name },
  cover_image_url: coverImageUrl,
  created_at: iso8601Millis(album.created_at),
  genre: album.genre,
  title: album.title,
  tracks_count: tracksCount,
  year: album.year,
});

// TrackSerializer view :summary.
export const trackSummary = (track: TrackRow, hasAudio: boolean) => ({
  id: track.id,
  disc_number: track.disc_number,
  download_status: track.download_status,
  duration: track.duration,
  file_format: track.file_format,
  has_audio: hasAudio,
  title: track.title,
  track_number: track.track_number,
  youtube_video_id: track.youtube_video_id,
});

export interface PlaylistRow {
  id: number;
  name: string;
  created_at: string;
  updated_at: string;
  playlist_tracks_count: number;
}

export interface PlaylistTrackRow {
  id: number;
  playlist_id: number;
  track_id: number;
  position: number;
}

type TrackRefs = { album: { id: number; title: string }; artist: { id: number; name: string } };

// PlaylistSerializer view :full.
export const playlistFull = (playlist: PlaylistRow) => ({
  id: playlist.id,
  created_at: iso8601Millis(playlist.created_at),
  name: playlist.name,
  tracks_count: playlist.playlist_tracks_count,
  updated_at: iso8601Millis(playlist.updated_at),
});

// PlaylistTrackSerializer view :full, with the track in TrackSerializer view :playlist_entry.
export const playlistEntry = (entry: PlaylistTrackRow, track: TrackRow, refs: TrackRefs, hasAudio: boolean) => ({
  playlist_track_id: entry.id,
  position: entry.position,
  track: {
    id: track.id,
    album: { id: refs.album.id, title: refs.album.title },
    artist: { id: refs.artist.id, name: refs.artist.name },
    duration: track.duration,
    has_audio: hasAudio,
    title: track.title,
  },
});

export interface TagRef {
  tagging_id: number;
  name: string;
  tag_type: string;
}

// TrackSerializer view :full, and :detail with the track's tags.
export function trackFull(track: TrackRow, refs: TrackRefs, hasAudio: boolean, tags?: TagRef[]) {
  return {
    id: track.id,
    album: { id: refs.album.id, title: refs.album.title },
    artist: { id: refs.artist.id, name: refs.artist.name },
    bitrate: track.bitrate,
    content_rating: track.content_rating,
    created_at: iso8601Millis(track.created_at),
    disc_number: track.disc_number,
    // Text in a Float column is a NaN or an Infinity Rails stored, which its JSON writes as null.
    duration: typeof track.duration === "number" ? track.duration : null,
    file_format: track.file_format,
    file_size: track.file_size,
    has_audio: hasAudio,
    language: track.language,
    lyrics: track.lyrics,
    release_year: track.release_year,
    ...(tags ? { tags } : {}),
    title: track.title,
    track_number: track.track_number,
  };
}

export interface FavoriteRow {
  id: number;
  favorable_type: string;
  favorable_id: number;
  created_at: string;
}

export type Favorable = { id: number; title: string; artist: { name: string } } | { id: number; name: string };

// FavoriteSerializer: what the favorite is of, for a track, album or artist; null for anything else.
export const favoriteView = (favorite: FavoriteRow, favorable: Favorable | null) => ({
  id: favorite.id,
  created_at: iso8601Millis(favorite.created_at),
  favorable,
  favorable_id: favorite.favorable_id,
  favorable_type: favorite.favorable_type,
});

export interface PlayHistoryRow {
  id: number;
  track_id: number;
  played_at: string;
}

// PlayHistorySerializer, with the track in TrackSerializer view :embedded.
export const playHistoryView = (play: PlayHistoryRow, track: TrackRow, refs: TrackRefs) => ({
  id: play.id,
  played_at: iso8601Millis(play.played_at),
  track: trackEmbedded(track, refs),
});

// TrackSerializer view :embedded.
export const trackEmbedded = (track: TrackRow, refs: TrackRefs) => ({
  id: track.id,
  album: { id: refs.album.id, title: refs.album.title },
  artist: { id: refs.artist.id, name: refs.artist.name },
  duration: track.duration,
  title: track.title,
});

// ArtistSerializer view :summary.
export const artistSummary = (artist: ArtistRow) => ({ id: artist.id, category: artist.category, name: artist.name });

// AlbumSerializer view :search_result.
export const albumSearchResult = (album: AlbumRow, artist: { id: number; name: string }) => ({
  id: album.id,
  artist: { id: artist.id, name: artist.name },
  genre: album.genre,
  title: album.title,
  year: album.year,
});

export interface TagRow {
  id: number;
  name: string;
  tag_type: string;
}

// TagSerializer.
export const tagView = (tag: TagRow) => ({ id: tag.id, name: tag.name, tag_type: tag.tag_type });
