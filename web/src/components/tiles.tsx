import {
  usePlayFromTile,
  type ListedAlbum,
  type ListedArtist,
  type Folder,
  type ListedPlaylist,
  type VideoEntry,
} from "../library";
import { episodeLabel } from "../videos";
import { counted, length } from "../words";
import { Cover, Mosaic } from "./cover";
import { Shelf } from "./page";
import { Tile, TileGrid } from "./tile-grid";

export function PlaylistTile({ playlist }: { playlist: ListedPlaylist }) {
  const play = usePlayFromTile();
  return (
    <Tile
      to={`/playlists/${playlist.id}`}
      picture={<Mosaic ids={playlist.cover_ids} className="aspect-square w-full rounded-xl" />}
      title={playlist.name}
      detail={counted(playlist.tracks_count, "song")}
      onPlay={playlist.tracks_count ? () => play.playlist(playlist.id) : undefined}
    />
  );
}

export function ArtistTile({ artist }: { artist: ListedArtist }) {
  const play = usePlayFromTile();
  return (
    <Tile
      to={`/artists/${artist.id}`}
      picture={<Cover id={artist.cover_id} className="aspect-square w-full rounded-full" />}
      title={artist.name}
      detail={counted(artist.songs_count, artist.category === "podcast" ? "episode" : "song")}
      onPlay={() => play.artist(artist.id)}
    />
  );
}

export function AlbumTile({ album }: { album: ListedAlbum }) {
  const play = usePlayFromTile();
  return (
    <Tile
      to={`/albums/${album.id}`}
      picture={<Cover id={album.cover_id} className="aspect-square w-full rounded-xl" />}
      title={album.title}
      detail={album.artist}
      onPlay={() => play.album(album.id)}
    />
  );
}

// How far a video was watched, along the foot of its picture.
export function VideoPicture({ video, className = "" }: { video: VideoEntry; className?: string }) {
  const watched = video.finished ? 1 : video.duration ? video.position / video.duration : 0;
  return (
    <Cover id={video.cover_id} className={`aspect-video ${className}`}>
      {watched > 0 && (
        <span className="absolute inset-x-0 bottom-0 h-1.5 bg-media/60">
          <span className="block h-full bg-primary-strong" style={{ width: `${watched * 100}%` }} />
        </span>
      )}
    </Cover>
  );
}

export function VideoTile({ video }: { video: VideoEntry }) {
  const episode = video.season !== null || video.episode !== null;
  return (
    <Tile
      to={`/videos/${video.id}`}
      picture={<VideoPicture video={video} className="w-full rounded-xl" />}
      title={episode && video.folder_name ? video.folder_name : video.title}
      detail={episode ? episodeLabel(video) : [video.year, length(video.duration ?? 0)].filter(Boolean).join(", ")}
    />
  );
}

export function FolderTile({ folder }: { folder: Folder }) {
  return (
    <Tile
      to={`/shows/${folder.id}`}
      picture={<Cover id={folder.cover_id} className="aspect-video w-full rounded-xl" />}
      title={folder.name}
      detail={counted(folder.videos_count, folder.kind === "show" ? "episode" : "movie")}
    />
  );
}

export function ContinueWatching({ videos }: { videos: VideoEntry[] }) {
  return (
    <Shelf title="Continue watching">
      <TileGrid items={videos} rows={1} shape="wide">
        {(video) => <VideoTile key={video.id} video={video} />}
      </TileGrid>
    </Shelf>
  );
}
