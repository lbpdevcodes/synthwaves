import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import { Cover } from "../components/cover";
import { ListHeader } from "../components/list-header";
import { Loaded, Note } from "../components/page";
import { SongList } from "../components/song-list";
import { albumQuery } from "../library";
import { songsAndLength } from "../words";

// An album's songs, in the order it was made to play.
export function AlbumPage() {
  const { id } = useParams();
  const album = useQuery(albumQuery(id!));

  return (
    <Loaded query={album} what="this album">
      {({ title, artist, artist_id, year, cover_id, songs }) => (
        <>
          <ListHeader
            parent="/albums"
            picture={<Cover id={cover_id} className="size-48 rounded-2xl" />}
            title={title}
            detail={
              <>
                <Link
                  to={`/artists/${artist_id}`}
                  className="-my-3 flex h-16 w-fit max-w-full items-center rounded-lg text-interactive active:opacity-70 focus-visible:outline-3 focus-visible:outline-interactive"
                >
                  <span className="truncate">{artist}</span>
                </Link>
                {year ? `${year}, ` : ""}
                {songsAndLength(songs)}
              </>
            }
            songs={songs}
          />
          {songs.length ? <SongList songs={songs} numbered /> : <Note>No songs on this album yet.</Note>}
        </>
      )}
    </Loaded>
  );
}
