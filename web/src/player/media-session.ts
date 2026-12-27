import type { QueueTrack } from "./queue";

// The lock screen's and the car's controls (navigator.mediaSession), as Rails' player wires them. The
// session and MediaMetadata are passed in, so this runs without a browser.
export interface Session {
  metadata: unknown;
  playbackState: string;
  setActionHandler(action: string, handler: ((details: { seekTime?: number }) => void) | null): void;
  setPositionState?(state: { duration: number; position: number; playbackRate: number }): void;
}

export interface Controls {
  resume(): void;
  pause(): void;
  previous(): void;
  next(): void;
  seek(seconds: number): void;
}

type MetadataInit = { title: string; artist: string; album: string };

export function describeTrack<M>(session: Session, track: QueueTrack, metadata: (init: MetadataInit) => M): void {
  session.metadata = metadata({ title: track.title, artist: track.artist, album: track.album });
}

export function bindControls(session: Session, controls: Controls): void {
  session.setActionHandler("play", () => controls.resume());
  session.setActionHandler("pause", () => controls.pause());
  session.setActionHandler("previoustrack", () => controls.previous());
  session.setActionHandler("nexttrack", () => controls.next());
  session.setActionHandler("seekto", (details) => controls.seek(details.seekTime ?? 0));
}

// The browser refuses a position with no length, or past the end.
export function showPlayback(session: Session, playing: boolean, currentTime: number, duration: number): void {
  session.playbackState = playing ? "playing" : "paused";
  if (!(duration > 0) || !Number.isFinite(duration)) return;
  session.setPositionState?.({ duration, position: Math.min(Math.max(currentTime, 0), duration), playbackRate: 1 });
}
