import { useWindowVirtualizer } from "@tanstack/react-virtual";
import { clock } from "../player/clock";
import { usePlayer } from "../player/player";
import { playFrom, type ListedTrack } from "../player/queue";
import { Cover } from "./cover";
import { useListFrame } from "./list-frame";

const ROW = 76;

// A list of songs, drawing only those near the screen. Tapping one plays the list from it.
export function SongList({ songs, numbered = false }: { songs: ListedTrack[]; numbered?: boolean }) {
  const player = usePlayer();
  const { ref, top } = useListFrame();
  const rows = useWindowVirtualizer({
    count: songs.length,
    estimateSize: () => ROW,
    overscan: 6,
    scrollMargin: top,
  });
  const start = (index: number) => {
    const queue = playFrom(songs, index);
    if (queue) player.play(queue);
  };

  return (
    <div ref={ref} role="list" className="relative -mx-3" style={{ height: rows.getTotalSize() }}>
      {rows.getVirtualItems().map((row) => {
        const song = songs[row.index]!;
        return (
          <div
            key={row.key}
            role="listitem"
            className="absolute inset-x-0"
            style={{ top: row.start - top, height: ROW }}
          >
            <SongRow
              song={song}
              number={numbered ? row.index + 1 : null}
              current={song.id === player.track?.id}
              onPlay={() => start(row.index)}
            />
          </div>
        );
      })}
    </div>
  );
}

export function SongRow({
  song,
  number = null,
  current,
  onPlay,
}: {
  song: Omit<ListedTrack, "has_audio"> & { has_audio?: boolean };
  number?: number | null;
  current: boolean;
  onPlay(): void;
}) {
  const playable = song.has_audio !== false;
  return (
    <button
      type="button"
      disabled={!playable}
      aria-current={current || undefined}
      onClick={onPlay}
      className={`flex h-19 w-full items-center gap-4 rounded-xl px-3 text-left active:bg-raised-strong focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-interactive disabled:opacity-50 ${current ? "bg-raised" : ""}`}
    >
      {number === null ? (
        <Cover id={song.cover_id} className="size-14 rounded-lg" />
      ) : (
        <span className="w-10 shrink-0 text-center text-xl text-muted tabular-nums">{number}</span>
      )}
      <span className="min-w-0 flex-1">
        <span className={`block truncate text-xl/7 font-medium ${current ? "text-primary-strong" : "text-ink"}`}>
          {song.title}
        </span>
        <span className="block truncate text-lg/6 text-muted">{playable ? song.artist : "No audio file"}</span>
      </span>
      <span className="shrink-0 text-lg text-muted tabular-nums">{clock(song.duration ?? 0)}</span>
    </button>
  );
}
