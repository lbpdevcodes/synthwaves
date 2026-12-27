import type { CSSProperties } from "react";
import { clock } from "./clock";
import { usePlaybackTime, type PlaybackTime } from "./playback-time";
import { usePlayer } from "./player";

// Where something playing is, as a line to drag along or tap. The line is thin and its touch area is
// 64 px tall.
export function SeekLine({ time, onSeek }: { time: PlaybackTime; onSeek(seconds: number): void }) {
  const { current, duration } = time;
  const at = Math.min(current, duration);
  return (
    <input
      type="range"
      aria-label="Seek"
      aria-valuetext={`${clock(at)} of ${clock(duration)}`}
      min={0}
      max={duration || 0}
      step="any"
      value={at}
      onChange={(event) => onSeek(Number(event.target.value))}
      className="horizon"
      style={{ "--at": `${duration ? (at / duration) * 100 : 0}%` } as CSSProperties}
    />
  );
}

export function SeekBar() {
  return <SeekLine time={usePlaybackTime()} onSeek={usePlayer().seek} />;
}
