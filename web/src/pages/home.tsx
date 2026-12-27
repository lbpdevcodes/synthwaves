import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { QuietLink } from "../components/buttons";
import { Mosaic, Cover } from "../components/cover";
import { HeartIcon, PlayIcon, SettingsIcon, ShuffleIcon } from "../components/icons";
import { Loaded, Note, PageTitle, Shelf } from "../components/page";
import { SongRow } from "../components/song-list";
import { TileGrid } from "../components/tile-grid";
import { ContinueWatching, PlaylistTile } from "../components/tiles";
import { homeQuery, playlistsQuery, shuffledLibrary, usePlayFromTile, usePlaySongs } from "../library";
import { recentlyPlayedFirst } from "../orders";
import { usePlayer } from "../player/player";
import { playFrom, type ListedTrack } from "../player/queue";

// The quickest ways to music: a tap here plays, before anything has to be found.
export function HomePage() {
  const home = useQuery(homeQuery);
  const playlists = useQuery(playlistsQuery);
  const recent = recentlyPlayedFirst(playlists.data ?? []).filter(({ id }) => id !== "favorites");

  return (
    <>
      <PageTitle
        beside={
          <QuietLink href="/settings" label="Settings">
            <SettingsIcon />
          </QuietLink>
        }
      >
        Listen
      </PageTitle>
      <QuickPlays favorites={playlists.data?.find(({ id }) => id === "favorites")?.cover_ids} />
      {recent.length > 0 && (
        <Shelf title="Playlists">
          <TileGrid items={recent} rows={1}>
            {(playlist) => <PlaylistTile key={playlist.id} playlist={playlist} />}
          </TileGrid>
        </Shelf>
      )}
      <Loaded query={home} what="what you played">
        {({ recent_songs, top_songs, continuing }) =>
          recent_songs.length + continuing.length === 0 ? (
            <Note>Songs you play show up here.</Note>
          ) : (
            <>
              {recent_songs.length > 0 && <Songs title="Played recently" songs={recent_songs} />}
              {continuing.length > 0 && <ContinueWatching videos={continuing} />}
              {top_songs.length > 0 && <Songs title="Most played lately" songs={top_songs} />}
            </>
          )
        }
      </Loaded>
    </>
  );
}

function QuickPlays({ favorites }: { favorites: number[] | undefined }) {
  const player = usePlayer();
  const play = usePlayFromTile();
  const songs = usePlaySongs();
  const queryClient = useQueryClient();
  const shuffleAll = () =>
    void queryClient.fetchQuery(shuffledLibrary).then(
      (picked) => songs.inOrder(picked),
      () => undefined,
    );

  return (
    <div className="grid gap-4 sm:grid-flow-col sm:auto-cols-fr">
      {player.track && !player.playing && (
        <QuickPlay
          picture={<Cover id={player.track.cover_id ?? null} className="size-full" />}
          Icon={PlayIcon}
          title="Resume"
          detail={player.track.title}
          onClick={player.resume}
        />
      )}
      {favorites && (
        <QuickPlay
          picture={<Mosaic ids={favorites} className="size-full" />}
          Icon={HeartIcon}
          title="Favorites"
          onClick={() => play.playlist("favorites")}
        />
      )}
      <QuickPlay Icon={ShuffleIcon} title="Shuffle everything" onClick={shuffleAll} />
    </div>
  );
}

function QuickPlay({
  picture,
  Icon,
  title,
  detail,
  onClick,
}: {
  picture?: ReactNode;
  Icon: typeof PlayIcon;
  title: string;
  detail?: string;
  onClick(): void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="relative isolate flex h-28 min-w-0 flex-col items-start justify-between overflow-hidden rounded-2xl bg-primary p-4 text-left text-on-primary active:brightness-125 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-interactive sm:h-36"
    >
      {picture && (
        <>
          <span className="absolute inset-0 -z-20">{picture}</span>
          <span className="absolute inset-0 -z-10 bg-canvas/70" />
        </>
      )}
      <Icon className="size-9" />
      <span className="w-full min-w-0">
        <span className="block text-xl/6 font-semibold">{title}</span>
        {detail && <span className="block truncate text-lg/6">{detail}</span>}
      </span>
    </button>
  );
}

function Songs({ title, songs }: { title: string; songs: ListedTrack[] }) {
  const player = usePlayer();
  return (
    <Shelf title={title}>
      <div role="list" className="-mx-3 grid lg:grid-cols-2">
        {songs.map((song, index) => (
          <div key={song.id} role="listitem" className="min-w-0">
            <SongRow
              song={song}
              current={song.id === player.track?.id}
              onPlay={() => player.play(playFrom(songs, index)!)}
            />
          </div>
        ))}
      </div>
    </Shelf>
  );
}
