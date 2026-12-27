import { useWindowVirtualizer } from "@tanstack/react-virtual";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { LetterJump } from "./letter-jump";
import { RoundButton } from "./buttons";
import { PlayIcon } from "./icons";
import { useListFrame } from "./list-frame";

const GAP = 20;
// A square holds a 64 px button on its picture, and a phone still fits two across. A video's picture is
// wide, so fewer fit.
const SHAPES = {
  square: { narrowest: (width: number) => (width < 500 ? 120 : 150), height: 1 },
  wide: { narrowest: () => 200, height: 9 / 16 },
};
const CAPTION = 68;

// Tiles in as many columns as fit, drawing only the rows near the screen: a library has thousands.
//
// `rows` keeps a shelf to its first few. Given names, one for each item in order, a button jumps to the first under a letter.
export function TileGrid<T>({
  items,
  names,
  rows: most = Infinity,
  shape = "square",
  children,
}: {
  items: T[];
  rows?: number;
  shape?: keyof typeof SHAPES;
  names?: string[];
  children(item: T): ReactNode;
}) {
  const { ref, width, top } = useListFrame();
  const { narrowest, height } = SHAPES[shape];
  const columns = Math.max(1, Math.floor((width + GAP) / (narrowest(width) + GAP)));
  const tile = (width - GAP * (columns - 1)) / columns;
  const rowHeight = Math.round(tile * height + CAPTION + GAP);
  const rows = useWindowVirtualizer({
    count: width ? Math.min(Math.ceil(items.length / columns), most) : 0,
    estimateSize: () => rowHeight,
    getItemKey: (index) => `${columns}-${rowHeight}-${index}`,
    overscan: 2,
    scrollMargin: top,
  });

  return (
    <>
      {names && (
        <LetterJump
          names={names}
          onJump={(index) => rows.scrollToIndex(Math.floor(index / columns), { align: "start" })}
        />
      )}
      <div ref={ref} className={`relative ${names ? "mr-18 sm:mr-20" : ""}`} style={{ height: rows.getTotalSize() }}>
        {rows.getVirtualItems().map((row) => (
          <div
            key={row.key}
            className="absolute inset-x-0 grid"
            style={{
              top: row.start - top,
              gap: GAP,
              gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
            }}
          >
            {items.slice(row.index * columns, (row.index + 1) * columns).map(children)}
          </div>
        ))}
      </div>
    </>
  );
}

// One thing to open, with a button on its picture that plays it straight away.
export function Tile({
  to,
  picture,
  title,
  detail,
  onPlay,
}: {
  to: string;
  picture: ReactNode;
  title: string;
  detail: string;
  onPlay?: () => void;
}) {
  return (
    <div className="relative min-w-0">
      <Link
        to={to}
        className="block rounded-xl active:opacity-80 focus-visible:outline-3 focus-visible:outline-offset-4 focus-visible:outline-interactive"
      >
        {picture}
        <span className="mt-2 block truncate text-lg/7 font-semibold text-ink">{title}</span>
        <span className="block truncate text-lg/7 text-muted">{detail}</span>
      </Link>
      {onPlay && (
        <div className="pointer-events-none absolute inset-x-0 top-0 flex aspect-square items-end justify-end p-2">
          <RoundButton label={`Play ${title}`} className="pointer-events-auto bg-primary shadow-lg" onClick={onPlay}>
            <PlayIcon />
          </RoundButton>
        </div>
      )}
    </div>
  );
}
