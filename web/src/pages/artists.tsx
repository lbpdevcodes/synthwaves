import { useQuery } from "@tanstack/react-query";
import { Choices } from "../components/buttons";
import { Loaded, Note, PageTitle } from "../components/page";
import { TileGrid } from "../components/tile-grid";
import { ArtistTile } from "../components/tiles";
import { artistsQuery } from "../library";
import { mostPlayedFirst } from "../orders";
import { usePreference } from "../preference";

const VIEWS = ["played", "name", "podcasts"] as const;

// The artists played most, all of them A to Z, or the podcasts.
export function ArtistsPage() {
  const artists = useQuery(artistsQuery);
  const [view, setView] = usePreference("artists.view", VIEWS);

  return (
    <>
      <PageTitle
        beside={
          <Choices
            label="Show artists"
            options={[
              { value: "played", label: "Most played" },
              { value: "name", label: "A–Z" },
              { value: "podcasts", label: "Podcasts" },
            ]}
            value={view}
            onChoose={setView}
          />
        }
      >
        Artists
      </PageTitle>
      <Loaded query={artists} what="your artists">
        {(all) => {
          const shown = all.filter(({ category }) => (category === "podcast") === (view === "podcasts"));
          if (shown.length === 0) return <Note>{view === "podcasts" ? "No podcasts yet." : "No artists yet."}</Note>;
          return (
            <TileGrid
              key={view}
              items={view === "played" ? mostPlayedFirst(shown) : shown}
              names={view === "name" ? shown.map(({ name }) => name) : undefined}
            >
              {(artist) => <ArtistTile key={artist.id} artist={artist} />}
            </TileGrid>
          );
        }}
      </Loaded>
    </>
  );
}
