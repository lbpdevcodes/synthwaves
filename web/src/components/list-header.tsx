import type { ReactNode } from "react";
import { usePlaySongs } from "../library";
import type { ListedTrack } from "../player/queue";
import { BackButton, PlayButton, ShuffleButton } from "./buttons";

// The head of a page about one thing to play: its picture, its name, and Play and Shuffle.
export function ListHeader({
  parent,
  picture,
  title,
  detail,
  songs,
  children,
}: {
  parent: string;
  picture: ReactNode;
  title: string;
  detail: ReactNode;
  songs: ListedTrack[];
  children?: ReactNode;
}) {
  const play = usePlaySongs();
  const silent = !songs.some((song) => song.has_audio);
  return (
    <header className="flex flex-wrap items-center gap-x-7 gap-y-5 pt-6 pb-7 sm:flex-nowrap">
      <div className="flex items-start gap-4 self-start">
        <BackButton to={parent} />
        {picture}
      </div>
      <div className="min-w-0 flex-1 basis-full sm:basis-0">
        <h1 className="line-clamp-2 pb-1 font-display text-5xl/none font-semibold text-ink">{title}</h1>
        <div className="mt-2 text-xl text-muted">{detail}</div>
        <div className="mt-5 flex flex-wrap gap-3">
          <PlayButton disabled={silent} onClick={() => play.inOrder(songs)} />
          <ShuffleButton disabled={silent} onClick={() => play.mixed(songs)} />
          {children}
        </div>
      </div>
    </header>
  );
}
