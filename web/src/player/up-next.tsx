import { useVirtualizer } from "@tanstack/react-virtual";
import { useRef } from "react";
import { SongRow } from "../components/song-list";
import { usePlayer } from "./player";

const ROW = 76;

// The queue, opened at the song playing. Tapping another jumps to it.
export function UpNext() {
  const { queue, jump } = usePlayer();
  const scroller = useRef<HTMLDivElement>(null);
  const tracks = queue?.tracks ?? [];
  const rows = useVirtualizer({
    count: tracks.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW,
    initialOffset: (queue?.index ?? 0) * ROW,
    overscan: 6,
  });

  return (
    <div ref={scroller} className="h-full overflow-y-auto overscroll-contain px-3">
      <div role="list" className="relative mx-auto max-w-3xl" style={{ height: rows.getTotalSize() }}>
        {rows.getVirtualItems().map((row) => (
          <div key={row.key} role="listitem" className="absolute inset-x-0" style={{ top: row.start }}>
            <SongRow song={tracks[row.index]!} current={row.index === queue?.index} onPlay={() => jump(row.index)} />
          </div>
        ))}
      </div>
    </div>
  );
}
