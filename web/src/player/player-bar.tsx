import { Link } from "react-router";
import { RoundButton } from "../components/buttons";
import { Cover } from "../components/cover";
import { NextIcon, PauseIcon, PlayIcon, PreviousIcon } from "../components/icons";
import { usePlaybackTime } from "./playback-time";
import { usePlayer } from "./player";

function Progress() {
  const { current, duration } = usePlaybackTime();
  return (
    <div className="h-1 bg-raised-strong">
      <div className="h-full bg-primary-strong" style={{ width: `${duration ? (current / duration) * 100 : 0}%` }} />
    </div>
  );
}

// The song playing and its controls, at the foot of every page. The song opens Now Playing, which has
// the seek line and the rest. A long title gives way before any control.
export function PlayerBar() {
  const player = usePlayer();
  const { track } = player;
  if (!track) return null;

  return (
    <section aria-label="Player" className="bg-surface">
      <Progress />
      <div className="flex h-23 items-center gap-2 px-3 sm:gap-4 sm:px-5">
        <Link
          to="/now-playing"
          aria-label={`Now playing: ${track.title} by ${track.artist}`}
          className="flex h-19 min-w-0 flex-1 items-center gap-4 rounded-xl active:bg-raised focus-visible:outline-3 focus-visible:outline-interactive"
        >
          <Cover id={track.cover_id ?? null} className="size-16 rounded-lg" />
          <span className="min-w-0" data-player-title>
            <span className="block truncate text-xl font-semibold text-ink">{track.title}</span>
            <span className="block truncate text-lg text-muted">{track.artist}</span>
          </span>
        </Link>
        <RoundButton label="Previous" className="max-sm:hidden" onClick={player.previous}>
          <PreviousIcon className="size-9" />
        </RoundButton>
        <RoundButton
          label={player.playing ? "Pause" : "Play"}
          className="bg-primary sm:size-19"
          onClick={player.toggle}
        >
          {player.playing ? <PauseIcon className="size-10" /> : <PlayIcon className="size-10" />}
        </RoundButton>
        <RoundButton label="Next" disabled={!player.hasNext} onClick={player.next}>
          <NextIcon className="size-9" />
        </RoundButton>
      </div>
    </section>
  );
}
