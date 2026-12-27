import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useParams } from "react-router";
import { QuietButton } from "../components/buttons";
import { Cover } from "../components/cover";
import { ListHeader } from "../components/list-header";
import { Loaded, Note, Shelf } from "../components/page";
import { SongList } from "../components/song-list";
import { TileGrid } from "../components/tile-grid";
import { AlbumTile } from "../components/tiles";
import { artistQuery, type Artist } from "../library";
import { counted } from "../words";

const FIRST_SONGS = 5;

export function ArtistPage() {
  const { id } = useParams();
  const artist = useQuery(artistQuery(id!));
  return (
    <Loaded query={artist} what="this artist">
      {(data) => <ArtistDetails key={data.id} artist={data} />}
    </Loaded>
  );
}

// An artist's songs played most, then their albums. A podcast is one list of episodes.
function ArtistDetails({ artist: { name, category, songs, albums } }: { artist: Artist }) {
  const podcast = category === "podcast";
  const [allSongs, setAllSongs] = useState(podcast);
  const shown = allSongs ? songs : songs.slice(0, FIRST_SONGS);
  const cover = songs.find(({ cover_id }) => cover_id !== null)?.cover_id ?? null;

  return (
    <>
      <ListHeader
        parent="/artists"
        picture={<Cover id={cover} className="size-48 rounded-full" />}
        title={name}
        detail={
          podcast
            ? counted(songs.length, "episode")
            : `${counted(songs.length, "song")}, ${counted(albums.length, "album")}`
        }
        songs={songs}
      />
      {songs.length ? <SongList key={shown.length} songs={shown} /> : <Note>No songs yet.</Note>}
      {shown.length < songs.length && (
        <div className="mt-3">
          <QuietButton onClick={() => setAllSongs(true)}>Show all {counted(songs.length, "song")}</QuietButton>
        </div>
      )}
      {!podcast && albums.length > 0 && (
        <Shelf title="Albums">
          <TileGrid items={albums}>{(album) => <AlbumTile key={album.id} album={album} />}</TileGrid>
        </Shelf>
      )}
    </>
  );
}
