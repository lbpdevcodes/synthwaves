import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router";
import { Mosaic } from "../components/cover";
import { ListHeader } from "../components/list-header";
import { Loaded, Note } from "../components/page";
import { SongList } from "../components/song-list";
import { playlistQuery } from "../library";
import type { ListedTrack } from "../player/queue";
import { songsAndLength } from "../words";

const firstCovers = (songs: ListedTrack[]) =>
  [...new Set(songs.flatMap(({ cover_id }) => (cover_id === null ? [] : [cover_id])))].slice(0, 4);

// A playlist's songs in order.
export function PlaylistPage() {
  const { id } = useParams();
  const playlist = useQuery(playlistQuery(id!));

  return (
    <Loaded query={playlist} what="this playlist">
      {({ name, tracks }) => (
        <>
          <ListHeader
            parent="/playlists"
            picture={<Mosaic ids={firstCovers(tracks)} className="size-48 rounded-2xl" />}
            title={name}
            detail={songsAndLength(tracks)}
            songs={tracks}
          />
          {tracks.length ? <SongList songs={tracks} /> : <Note>No songs in this playlist yet.</Note>}
        </>
      )}
    </Loaded>
  );
}
