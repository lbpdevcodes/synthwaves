import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { send } from "../api";
import { volumeFor } from "./gain";
import { bindControls, describeTrack, showPlayback } from "./media-session";
import { playbackTime } from "./playback-time";
import { playedEnough } from "./plays";
import { advance, back, jumpTo, loadQueue, saveQueue, toggleShuffle, type Queue, type QueueTrack } from "./queue";
import { loadRepeat, nextRepeat, saveRepeat, type Repeat } from "./repeat";

export interface PlayerActions {
  play(queue: Queue): void;
  toggle(): void;
  resume(): void;
  pause(): void;
  next(): void;
  previous(): void;
  jump(index: number): void;
  seek(time: number): void;
  toggleShuffle(): void;
  cycleRepeat(): void;
}

export interface Player extends PlayerActions {
  queue: Queue | null;
  track: QueueTrack | null;
  playing: boolean;
  repeat: Repeat;
  hasNext: boolean;
}

const PlayerContext = createContext<Player | null>(null);

export function usePlayer(): Player {
  const player = useContext(PlayerContext);
  if (!player) throw new Error("usePlayer needs a PlayerProvider");
  return player;
}

const recordPlay = (track: QueueTrack) =>
  void send("POST", "/web/plays", { track_id: track.id }).catch(() => undefined);

// One <audio> element for the whole app. Its source is /web/tracks/:id/audio, which redirects to the
// signed file, and its volume is the track's loudness gain. The queue is kept in localStorage, so a
// visit opens where the last one stopped, paused, and fetches nothing until Play.
//
// Where the song is goes to playbackTime, not to the context, so a page draws again only when the song,
// the queue or play and pause change.
export function PlayerProvider({ children }: { children: ReactNode }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [queue, setQueue] = useState<Queue | null>(() => loadQueue(localStorage));
  const [repeat, setRepeat] = useState<Repeat>(() => loadRepeat(localStorage));
  const [playing, setPlaying] = useState(false);
  // Whether the listener wants it playing, whatever the element says after an error.
  const wanted = useRef(false);
  const recorded = useRef(false);
  const retried = useRef(false);
  const track = queue?.tracks[queue.index] ?? null;
  const session = "mediaSession" in navigator ? navigator.mediaSession : null;

  useEffect(() => {
    if (queue) saveQueue(localStorage, queue);
  }, [queue]);
  useEffect(() => saveRepeat(localStorage, repeat), [repeat]);

  // Plays in the same call as the tap that asked for it, as Safari requires of a gesture.
  const resume = () => {
    wanted.current = true;
    audio.current!.play().catch(() => setPlaying(false));
  };

  const start = (next: QueueTrack, play: boolean) => {
    const element = audio.current!;
    element.src = `/web/tracks/${next.id}/audio`;
    element.volume = volumeFor(next.gain_db, 1);
    recorded.current = false;
    retried.current = false;
    playbackTime.set({ current: 0, duration: next.duration ?? 0 });
    if (session) describeTrack(session, next, (init) => new MediaMetadata(init));
    if (play) resume();
  };

  const load = (next: Queue | null, play: boolean) => {
    if (!next) return;
    setQueue(next);
    start(next.tracks[next.index]!, play);
  };

  // What each action does with the player as it is now. The context hands out steady functions that call
  // these, so the lock screen's controls, bound once, never act on an old queue.
  const now: PlayerActions = {
    play: (next) => load(next, true),
    toggle: () => (audio.current!.paused ? now.resume() : now.pause()),
    resume,
    pause: () => {
      wanted.current = false;
      audio.current!.pause();
    },
    next: () => load(queue && advance(queue, repeat), true),
    previous: () => {
      if (!queue) return;
      const { queue: before, restart } = back(queue, audio.current!.currentTime);
      if (restart) audio.current!.currentTime = 0;
      else load(before, wanted.current);
    },
    jump: (index) => load(queue && jumpTo(queue, index), true),
    seek: (seconds) => {
      audio.current!.currentTime = seconds;
    },
    toggleShuffle: () => queue && setQueue(toggleShuffle(queue)),
    cycleRepeat: () => setRepeat(nextRepeat(repeat)),
  };
  const latest = useRef(now);
  latest.current = now;
  const actions = useMemo<PlayerActions>(
    () => ({
      play: (next) => latest.current.play(next),
      toggle: () => latest.current.toggle(),
      resume: () => latest.current.resume(),
      pause: () => latest.current.pause(),
      next: () => latest.current.next(),
      previous: () => latest.current.previous(),
      jump: (index) => latest.current.jump(index),
      seek: (seconds) => latest.current.seek(seconds),
      toggleShuffle: () => latest.current.toggleShuffle(),
      cycleRepeat: () => latest.current.cycleRepeat(),
    }),
    [],
  );

  useEffect(() => {
    if (session) bindControls(session, actions);
  }, [session, actions]);

  // The saved queue's track, loaded paused.
  useEffect(() => {
    if (track) start(track, false);
    // Once, on opening: later tracks start from the action that chose them.
  }, []);

  const showTime = () => {
    const element = audio.current!;
    const time = { current: element.currentTime, duration: element.duration || track?.duration || 0 };
    playbackTime.set(time);
    if (session) showPlayback(session, !element.paused, time.current, time.duration);
  };

  const onTimeUpdate = () => {
    const element = audio.current!;
    showTime();
    if (track && !recorded.current && playedEnough(element.currentTime, element.duration)) {
      recorded.current = true;
      recordPlay(track);
    }
  };

  const onPlayback = (isPlaying: boolean) => {
    setPlaying(isPlaying);
    showTime();
  };

  const onEnded = () => {
    const next = queue && (repeat === "one" ? queue : advance(queue, repeat));
    if (next) return load(next, true);
    wanted.current = false;
    setPlaying(false);
  };

  // A signed URL lasts five minutes, so a resume after a long pause, or a dropped connection, can fail.
  // The track loads once more through /web/tracks/:id/audio, signed afresh, from where it was.
  const onError = () => {
    const element = audio.current!;
    if (!track || retried.current) return setPlaying(false);
    retried.current = true;
    element.src = `/web/tracks/${track.id}/audio#t=${element.currentTime}`;
    if (wanted.current) element.play().catch(() => setPlaying(false));
  };

  const player = useMemo<Player>(
    () => ({
      ...actions,
      queue,
      track,
      playing,
      repeat,
      hasNext: queue !== null && advance(queue, repeat) !== null,
    }),
    [actions, queue, track, playing, repeat],
  );

  return (
    <PlayerContext.Provider value={player}>
      {children}
      <audio
        ref={audio}
        preload="none"
        onPlay={() => onPlayback(true)}
        onPause={() => onPlayback(false)}
        onTimeUpdate={onTimeUpdate}
        onLoadedMetadata={onTimeUpdate}
        onEnded={onEnded}
        onError={onError}
      />
    </PlayerContext.Provider>
  );
}
