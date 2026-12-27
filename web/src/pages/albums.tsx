import { useQuery } from "@tanstack/react-query";
import { Choices } from "../components/buttons";
import { Loaded, Note, PageTitle } from "../components/page";
import { TileGrid } from "../components/tile-grid";
import { AlbumTile } from "../components/tiles";
import { albumsQuery } from "../library";
import { newestFirst } from "../orders";
import { usePreference } from "../preference";

const KINDS = ["albums", "singles"] as const;
const SORTS = ["new", "name"] as const;

// Albums newest first or A to Z. Most hold a single song, so those wait under Singles.
export function AlbumsPage() {
  const albums = useQuery(albumsQuery);
  const [kind, setKind] = usePreference("albums.kind", KINDS);
  const [sort, setSort] = usePreference("albums.sort", SORTS);

  return (
    <>
      <PageTitle
        beside={
          <>
            <Choices
              label="Show"
              options={[
                { value: "albums", label: "Albums" },
                { value: "singles", label: "Singles" },
              ]}
              value={kind}
              onChoose={setKind}
            />
            <Choices
              label="Sort albums"
              options={[
                { value: "new", label: "New" },
                { value: "name", label: "A–Z" },
              ]}
              value={sort}
              onChoose={setSort}
            />
          </>
        }
      >
        Albums
      </PageTitle>
      <Loaded query={albums} what="your albums">
        {(all) => {
          const shown = all.filter(({ songs_count }) => (songs_count === 1) === (kind === "singles"));
          if (shown.length === 0) return <Note>{kind === "singles" ? "No singles yet." : "No albums yet."}</Note>;
          return (
            <TileGrid
              key={`${kind}-${sort}`}
              items={sort === "new" ? newestFirst(shown) : shown}
              names={sort === "name" ? shown.map(({ title }) => title) : undefined}
            >
              {(album) => <AlbumTile key={album.id} album={album} />}
            </TileGrid>
          );
        }}
      </Loaded>
    </>
  );
}
