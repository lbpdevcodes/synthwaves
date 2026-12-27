import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { QuietButton, RoundButton } from "../components/buttons";
import { CloseIcon, SearchIcon } from "../components/icons";
import { Loaded, Note, Shelf } from "../components/page";
import { SongList } from "../components/song-list";
import { TileGrid } from "../components/tile-grid";
import { AlbumTile, ArtistTile, FolderTile, PlaylistTile, VideoTile } from "../components/tiles";
import { searchQuery, type Found } from "../library";
import { useRecentSearches } from "../searches";

const PAUSE = 250;

// One field over the whole library. The search is kept in the address, so Back from a result returns to it.
export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const search = params.get("q") ?? "";
  const [typed, setTyped] = useState(search);
  const field = useRef<HTMLInputElement>(null);
  const { searches, save } = useRecentSearches();

  useEffect(() => {
    if (typed === search) return;
    const timer = setTimeout(() => setParams(typed ? { q: typed } : {}, { replace: true }), PAUSE);
    return () => clearTimeout(timer);
  }, [typed, search, setParams]);

  const clear = () => {
    setTyped("");
    field.current!.focus();
  };

  return (
    <>
      <div
        role="search"
        className="mt-6 mb-2 flex h-18 items-center rounded-full border-2 border-line-strong bg-surface pr-0.5 pl-5 focus-within:border-interactive"
      >
        <SearchIcon className="size-8 shrink-0 text-muted" />
        <input
          ref={field}
          type="text"
          inputMode="search"
          enterKeyHint="search"
          aria-label="Search your library"
          placeholder="Artist, album or song"
          autoFocus={!search}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          onKeyDown={(event) => event.key === "Enter" && field.current!.blur()}
          className="h-16 min-w-0 flex-1 bg-transparent px-3 text-2xl text-ink select-text placeholder:text-faint focus:outline-none"
        />
        {typed && (
          <RoundButton label="Clear search" onClick={clear}>
            <CloseIcon />
          </RoundButton>
        )}
      </div>
      {search.trim() ? (
        <Results search={search.trim()} onUse={() => save(search)} />
      ) : (
        searches.length > 0 && (
          <Shelf title="Recent searches">
            <div className="flex flex-wrap gap-3">
              {searches.map((past) => (
                <QuietButton key={past} onClick={() => setTyped(past)}>
                  {past}
                </QuietButton>
              ))}
            </div>
          </Shelf>
        )
      )}
    </>
  );
}

const isEmpty = (found: Found) => Object.values(found).every((items: unknown[]) => items.length === 0);

// What matched, by kind. Using any of it is what makes the search worth remembering.
function Results({ search, onUse }: { search: string; onUse(): void }) {
  const found = useQuery({ ...searchQuery(search), placeholderData: keepPreviousData });
  return (
    <Loaded query={found} what="results">
      {(results) =>
        isEmpty(results) ? (
          <Note>Nothing in your library matches “{search}”. Try fewer letters.</Note>
        ) : (
          <div onClickCapture={onUse}>
            {results.artists.length > 0 && (
              <Shelf title="Artists">
                <TileGrid items={results.artists} rows={1}>
                  {(artist) => <ArtistTile key={artist.id} artist={artist} />}
                </TileGrid>
              </Shelf>
            )}
            {results.songs.length > 0 && (
              <Shelf title="Songs">
                <SongList songs={results.songs} />
              </Shelf>
            )}
            {results.albums.length > 0 && (
              <Shelf title="Albums">
                <TileGrid items={results.albums}>{(album) => <AlbumTile key={album.id} album={album} />}</TileGrid>
              </Shelf>
            )}
            {results.folders.length > 0 && (
              <Shelf title="Shows and collections">
                <TileGrid items={results.folders} shape="wide">
                  {(folder) => <FolderTile key={folder.id} folder={folder} />}
                </TileGrid>
              </Shelf>
            )}
            {results.videos.length > 0 && (
              <Shelf title="Videos">
                <TileGrid items={results.videos} shape="wide">
                  {(video) => <VideoTile key={video.id} video={video} />}
                </TileGrid>
              </Shelf>
            )}
            {results.playlists.length > 0 && (
              <Shelf title="Playlists">
                <TileGrid items={results.playlists}>
                  {(playlist) => <PlaylistTile key={playlist.id} playlist={playlist} />}
                </TileGrid>
              </Shelf>
            )}
          </div>
        )
      }
    </Loaded>
  );
}
