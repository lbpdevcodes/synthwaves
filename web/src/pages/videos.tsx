import { useQuery } from "@tanstack/react-query";
import { Loaded, Note, PageTitle, Shelf } from "../components/page";
import { TileGrid } from "../components/tile-grid";
import { ContinueWatching, FolderTile, VideoTile } from "../components/tiles";
import { videosQuery, type Folder } from "../library";

// What was left part way, then shows, collections of movies, and every movie A to Z.
export function VideosPage() {
  const videos = useQuery(videosQuery);
  return (
    <>
      <PageTitle>Videos</PageTitle>
      <Loaded query={videos} what="your videos">
        {({ continuing, folders, movies }) =>
          folders.length + movies.length === 0 ? (
            <Note>No videos yet. Upload one, and it shows up here once it's ready.</Note>
          ) : (
            <div className="-mt-8">
              {continuing.length > 0 && <ContinueWatching videos={continuing} />}
              <Folders title="Shows" folders={folders.filter(({ kind }) => kind === "show")} />
              <Folders title="Collections" folders={folders.filter(({ kind }) => kind === "collection")} />
              {movies.length > 0 && (
                <Shelf title="Movies">
                  <TileGrid items={movies} shape="wide">
                    {(movie) => <VideoTile key={movie.id} video={movie} />}
                  </TileGrid>
                </Shelf>
              )}
            </div>
          )
        }
      </Loaded>
    </>
  );
}

function Folders({ title, folders }: { title: string; folders: Folder[] }) {
  if (folders.length === 0) return null;
  return (
    <Shelf title={title}>
      <TileGrid items={folders} shape="wide">
        {(folder) => <FolderTile key={folder.id} folder={folder} />}
      </TileGrid>
    </Shelf>
  );
}
