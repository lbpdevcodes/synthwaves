import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { QuietButton, RoundButton } from "../components/buttons";
import { Cover } from "../components/cover";
import {
  DownIcon,
  HeartIcon,
  HeartOutlineIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PreviousIcon,
  QueueIcon,
  RepeatIcon,
  RepeatOneIcon,
  ShuffleIcon,
} from "../components/icons";
import { useFavorite } from "../favorites";
import { clock } from "../player/clock";
import { usePlaybackTime } from "../player/playback-time";
import { usePlayer, type Player } from "../player/player";
import type { QueueTrack } from "../player/queue";
import { SeekBar } from "../player/seek-bar";
import { UpNext } from "../player/up-next";

const REPEAT_LABELS = { off: "Repeat is off", all: "Repeating the queue", one: "Repeating this song" };

// The song playing, over the whole screen: its cover is a sun that sets as the song goes, and the
// horizon it sets behind is the seek line.
export function NowPlayingPage() {
  const player = usePlayer();
  const navigate = useNavigate();
  const [queueOpen, setQueueOpen] = useState(false);
  const { track } = player;
  const close = () => (window.history.state?.idx > 0 ? navigate(-1) : navigate("/"));

  return (
    <main className="fixed inset-0 flex flex-col overflow-hidden bg-(image:--backdrop-hero) pb-[env(safe-area-inset-bottom)]">
      <header className="flex shrink-0 items-center justify-between p-3 sm:px-5">
        <RoundButton label="Close Now Playing" onClick={close}>
          <DownIcon className="size-10" />
        </RoundButton>
        {track && (
          <QuietButton aria-pressed={queueOpen} onClick={() => setQueueOpen(!queueOpen)}>
            <QueueIcon /> {queueOpen ? "Hide queue" : "Up next"}
          </QuietButton>
        )}
      </header>
      {!track ? (
        <div className="grid flex-1 place-items-center p-6 text-center">
          <p className="text-2xl text-ink">
            Nothing is playing.{" "}
            <Link to="/playlists" className="inline-flex h-16 items-center text-interactive underline">
              Pick a playlist
            </Link>
          </p>
        </div>
      ) : (
        <>
          <div className="min-h-0 flex-1">{queueOpen ? <UpNext /> : <Sunset coverId={track.cover_id ?? null} />}</div>
          <SeekBar />
          <Controls player={player} track={track} />
        </>
      )}
    </main>
  );
}

function Sunset({ coverId }: { coverId: number | null }) {
  const { current, duration } = usePlaybackTime();
  const set = duration ? Math.min(current / duration, 1) : 0;
  return (
    <div className="sky">
      <div className="sun" style={{ "--set": set } as React.CSSProperties}>
        <Cover id={coverId} className="size-full" />
      </div>
    </div>
  );
}

function Times() {
  const { current, duration } = usePlaybackTime();
  return (
    <div className="flex justify-between text-lg text-muted tabular-nums">
      <span>{clock(current)}</span>
      <span>{clock(duration)}</span>
    </div>
  );
}

// The ground below the horizon: a grid that runs away to it, as flat lines, which any car's browser
// draws cheaply.
const RAYS = Array.from({ length: 25 }, (_, index) => index - 12);
const ROWS = Array.from({ length: 6 }, (_, index) => 100 * ((index + 1) / 6) ** 1.8);
const GRID = [...RAYS.map((ray) => `M${50 + ray * 9} 0L${50 + ray * 26} 100`), ...ROWS.map((y) => `M0 ${y}H100`)].join(
  "",
);

function Floor() {
  return (
    <svg
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      aria-hidden="true"
      className="absolute inset-0 size-full stroke-(--palette-violet) opacity-25"
    >
      <path d={GRID} fill="none" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function Heart({ trackId }: { trackId: number }) {
  const { favorite, toggle } = useFavorite(trackId);
  return (
    <RoundButton
      label="Favorite"
      aria-pressed={favorite}
      className={favorite ? "text-primary-strong" : "text-muted"}
      onClick={toggle}
    >
      {favorite ? <HeartIcon className="size-9" /> : <HeartOutlineIcon className="size-9" />}
    </RoundButton>
  );
}

function Controls({ player, track }: { player: Player; track: QueueTrack }) {
  const shuffled = player.queue?.unshuffled !== undefined;
  const on = "text-primary-strong bg-raised";
  return (
    <div className="relative -mt-8 shrink-0 px-5 pt-6 pb-5 sm:px-8">
      <Floor />
      <div className="relative">
        <Times />
        <div className="flex items-center gap-3">
          <span className="size-16 shrink-0 max-sm:hidden" />
          <div className="min-w-0 flex-1 sm:text-center">
            <h1 className="truncate font-display text-4xl/12 font-semibold text-ink">{track.title}</h1>
            <p className="truncate text-xl text-muted">{track.artist}</p>
          </div>
          <Heart trackId={track.id} />
        </div>
        <div className="mt-3 flex items-center justify-center gap-1 sm:gap-6">
          <RoundButton
            label="Shuffle"
            aria-pressed={shuffled}
            className={shuffled ? on : "text-muted"}
            onClick={player.toggleShuffle}
          >
            <ShuffleIcon />
          </RoundButton>
          <RoundButton label="Previous" className="sm:size-20" onClick={player.previous}>
            <PreviousIcon className="size-12" />
          </RoundButton>
          <RoundButton
            label={player.playing ? "Pause" : "Play"}
            className="size-20 bg-ink text-canvas sm:size-24"
            onClick={player.toggle}
          >
            {player.playing ? <PauseIcon className="size-12" /> : <PlayIcon className="size-12" />}
          </RoundButton>
          <RoundButton label="Next" className="sm:size-20" disabled={!player.hasNext} onClick={player.next}>
            <NextIcon className="size-12" />
          </RoundButton>
          <RoundButton
            label={REPEAT_LABELS[player.repeat]}
            className={player.repeat === "off" ? "text-muted" : on}
            onClick={player.cycleRepeat}
          >
            {player.repeat === "one" ? <RepeatOneIcon /> : <RepeatIcon />}
          </RoundButton>
        </div>
      </div>
    </div>
  );
}
