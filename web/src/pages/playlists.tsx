import { useQuery } from "@tanstack/react-query";
import { Choices } from "../components/buttons";
import { Loaded, Note, PageTitle } from "../components/page";
import { TileGrid } from "../components/tile-grid";
import { PlaylistTile } from "../components/tiles";
import { playlistsQuery } from "../library";
import { recentlyPlayedFirst } from "../orders";
import { usePreference } from "../preference";

const SORTS = ["recent", "name"] as const;

// Every playlist, with Favorites first. The Worker lists them A to Z.
export function PlaylistsPage() {
  const playlists = useQuery(playlistsQuery);
  const [sort, setSort] = usePreference("playlists.sort", SORTS);

  return (
    <>
      <PageTitle
        beside={
          <Choices
            label="Sort playlists"
            options={[
              { value: "recent", label: "Recent" },
              { value: "name", label: "A–Z" },
            ]}
            value={sort}
            onChoose={setSort}
          />
        }
      >
        Playlists
      </PageTitle>
      <Loaded query={playlists} what="your playlists">
        {(all) =>
          all.length === 0 ? (
            <Note>No playlists yet. Make one in the iOS or Mac app, and it shows up here.</Note>
          ) : (
            <TileGrid items={sort === "recent" ? recentlyPlayedFirst(all) : all}>
              {(playlist) => <PlaylistTile key={playlist.id} playlist={playlist} />}
            </TileGrid>
          )
        }
      </Loaded>
    </>
  );
}
