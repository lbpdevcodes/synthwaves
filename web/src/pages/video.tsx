import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type SyntheticEvent } from "react";
import { useNavigate, useParams } from "react-router";
import { send } from "../api";
import { BackButton, QuietButton, RoundButton } from "../components/buttons";
import { NextIcon, PauseIcon, PlayIcon, SubtitlesIcon } from "../components/icons";
import { Loaded } from "../components/page";
import { videoQuery, type Subtitle, type Video } from "../library";
import { clock } from "../player/clock";
import { bindControls } from "../player/media-session";
import { usePlayer } from "../player/player";
import { SeekLine } from "../player/seek-bar";
import { episodeLabel, worthSaving } from "../videos";

const CONTROLS_STAY = 4000;
const SUBTITLES = "synthwaves.subtitles";

export function VideoPage() {
  const { id } = useParams();
  const video = useQuery(videoQuery(id!));
  return (
    <main className="fixed inset-0 bg-media text-on-media">
      {video.data ? (
        <VideoPlayer key={video.data.id} video={video.data} />
      ) : (
        <div className="p-5">
          <BackButton to="/videos" />
          <Loaded query={video} what="this video">
            {() => null}
          </Loaded>
        </div>
      )}
    </main>
  );
}

// A video over the whole screen. A tap shows the controls, which leave after a few seconds of playing.
function VideoPlayer({ video }: { video: Video }) {
  const music = usePlayer();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const element = useRef<HTMLVideoElement>(null);
  const saved = useRef(video.position);
  const retried = useRef(false);
  const startAt = useRef(video.position);
  const [time, setTime] = useState({ current: video.position, duration: video.duration ?? 0 });
  const [playing, setPlaying] = useState(false);
  const [waiting, setWaiting] = useState(true);
  const [failed, setFailed] = useState(false);
  const [shown, setShown] = useState(true);
  const [touched, setTouched] = useState(0);
  const [choosing, setChoosing] = useState(false);
  // The language is kept for the next video, and the choice is by id: two of a video's can share a label.
  const [subtitle, setSubtitle] = useState(
    () => video.subtitles.find(({ label }) => label === localStorage.getItem(SUBTITLES))?.id ?? null,
  );

  const save = (player: HTMLVideoElement) => {
    // Nothing to save until it has opened: a video the car refuses keeps the place it had.
    if (!player.readyState) return Promise.resolve();
    const position = player.currentTime;
    saved.current = position;
    return send("PUT", `/web/videos/${video.id}/position`, { position }).catch(() => undefined);
  };

  // Only one thing plays: the music stops, and the car's buttons work the video until it closes.
  useEffect(() => {
    music.pause();
    const player = element.current!;
    const seekTo = (seconds: number) => (player.currentTime = seconds);
    if ("mediaSession" in navigator)
      bindControls(navigator.mediaSession, {
        resume: () => void player.play().catch(() => undefined),
        pause: () => player.pause(),
        previous: () => seekTo(player.currentTime - 10),
        next: () => seekTo(player.currentTime + 30),
        seek: seekTo,
      });
    player.play().catch(() => undefined);
    const leave = () => void save(player);
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      if ("mediaSession" in navigator) bindControls(navigator.mediaSession, music);
      void save(player).then(() =>
        Promise.all(["videos", "show", "home"].map((name) => queryClient.invalidateQueries({ queryKey: [name] }))),
      );
    };
    // Once for the video: the page mounts another player for the next.
  }, []);

  useEffect(() => {
    if (!playing || choosing) return;
    const timer = setTimeout(() => setShown(false), CONTROLS_STAY);
    return () => clearTimeout(timer);
  }, [playing, choosing, touched, shown]);

  useEffect(() => {
    for (const [index, track] of [...element.current!.textTracks].entries())
      track.mode = video.subtitles[index]?.id === subtitle ? "showing" : "disabled";
  }, [subtitle]);

  const showTime = ({ currentTarget }: SyntheticEvent<HTMLVideoElement>) => {
    const { currentTime, duration } = currentTarget;
    setTime({ current: currentTime, duration: duration || video.duration || 0 });
    if (worthSaving(saved.current, currentTime)) void save(currentTarget);
  };
  const seek = (seconds: number) => {
    element.current!.currentTime = seconds;
    setTime((now) => ({ ...now, current: seconds }));
  };
  // A tap may always play, so a refusal here is the car's. A play cut short by a pause isn't one.
  const refused = (error: DOMException) => error.name !== "AbortError" && setFailed(true);
  const toggle = () =>
    element.current!.paused ? void element.current!.play().catch(refused) : element.current!.pause();

  const load = () => {
    startAt.current = time.current;
    setFailed(false);
    setWaiting(true);
    element.current!.load();
    element.current!.play().catch(() => undefined);
  };
  // A signed URL can run out behind a long pause, so the first failure loads it afresh, where it was.
  const onError = () => {
    if (retried.current) return setFailed(true);
    retried.current = true;
    load();
  };
  const playNext = () => video.next && navigate(`/videos/${video.next.id}`, { replace: true });

  const label = [video.folder?.name, episodeLabel(video)].filter(Boolean).join(", ");
  const visible = shown || !playing || failed;

  return (
    <div className="size-full" onPointerDownCapture={() => setTouched((times) => times + 1)}>
      <video
        ref={element}
        src={`/web/videos/${video.id}/file`}
        playsInline
        preload="auto"
        className="size-full object-contain"
        onLoadedMetadata={(event) => {
          event.currentTarget.currentTime = startAt.current;
          showTime(event);
        }}
        onTimeUpdate={showTime}
        onPlay={() => setPlaying(true)}
        onPlaying={() => setWaiting(false)}
        onCanPlay={() => setWaiting(false)}
        onWaiting={() => setWaiting(true)}
        onPause={(event) => {
          setPlaying(false);
          void save(event.currentTarget);
        }}
        onEnded={playNext}
        onError={onError}
      >
        {video.subtitles.map(({ id, label, language }) => (
          <track
            key={id}
            kind="subtitles"
            src={`/web/videos/${video.id}/subtitles/${id}`}
            label={label}
            srcLang={language ?? undefined}
          />
        ))}
      </video>
      <button
        type="button"
        aria-label={visible ? "Hide controls" : "Show controls"}
        className="absolute inset-0"
        onClick={() => setShown(!visible)}
      />
      {failed ? (
        <Failure onRetry={load} />
      ) : (
        visible && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center gap-6 bg-media/45 *:pointer-events-auto sm:gap-12">
            <SkipButton label="Back 10 seconds" onClick={() => seek(Math.max(time.current - 10, 0))}>
              −10
            </SkipButton>
            <RoundButton
              label={playing ? "Pause" : "Play"}
              className="size-28 bg-ink text-canvas"
              aria-busy={waiting}
              onClick={toggle}
            >
              {playing ? <PauseIcon className="size-14" /> : <PlayIcon className="size-14" />}
            </RoundButton>
            <SkipButton label="Forward 30 seconds" onClick={() => seek(Math.min(time.current + 30, time.duration))}>
              +30
            </SkipButton>
          </div>
        )
      )}
      {visible && (
        <>
          <header className="absolute inset-x-0 top-0 flex items-center gap-4 p-3 sm:p-5">
            <BackButton to={video.folder ? `/shows/${video.folder.id}` : "/videos"} label="Close video" />
            <div className="pointer-events-none min-w-0 flex-1">
              <h1 className="truncate font-display text-3xl font-semibold">{video.title}</h1>
              {label && <p className="truncate text-lg">{label}</p>}
            </div>
            {video.subtitles.length > 0 && (
              <RoundButton
                label="Subtitles"
                aria-expanded={choosing}
                className="bg-raised"
                onClick={() => setChoosing(!choosing)}
              >
                <SubtitlesIcon />
              </RoundButton>
            )}
          </header>
          {!failed && (
            <footer className="absolute inset-x-0 bottom-0 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
              <SeekLine time={time} onSeek={seek} />
              <div className="flex h-16 items-center justify-between text-xl tabular-nums">
                <span>
                  {clock(time.current)} of {clock(time.duration)}
                  {waiting && playing && ", loading…"}
                </span>
                {video.next && (
                  <QuietButton onClick={playNext}>
                    <NextIcon /> Next episode
                  </QuietButton>
                )}
              </div>
            </footer>
          )}
          {choosing && (
            <SubtitleChoices
              subtitles={video.subtitles}
              value={subtitle}
              onChoose={(chosen) => {
                localStorage.setItem(SUBTITLES, chosen?.label ?? "");
                setSubtitle(chosen?.id ?? null);
                setChoosing(false);
              }}
            />
          )}
        </>
      )}
    </div>
  );
}

function SkipButton({ label, onClick, children }: { label: string; onClick(): void; children: string }) {
  return (
    <RoundButton label={label} className="size-20 bg-raised text-2xl font-semibold tabular-nums" onClick={onClick}>
      {children}
    </RoundButton>
  );
}

function Failure({ onRetry }: { onRetry(): void }) {
  return (
    <div
      role="alert"
      className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-5 bg-media p-8 text-center *:pointer-events-auto"
    >
      <p className="max-w-xl text-2xl">
        This video won't start. Some cars block video while they are moving, so park and try again, or check the
        connection.
      </p>
      <QuietButton onClick={onRetry}>Try again</QuietButton>
    </div>
  );
}

function SubtitleChoices({
  subtitles,
  value,
  onChoose,
}: {
  subtitles: Subtitle[];
  value: number | null;
  onChoose(subtitle: Subtitle | null): void;
}) {
  return (
    <ul
      aria-label="Subtitles"
      className="absolute top-24 right-3 z-10 max-h-[calc(100%-8rem)] w-72 overflow-y-auto rounded-2xl bg-surface p-2 sm:right-5"
    >
      {[null, ...subtitles].map((subtitle) => (
        <li key={subtitle?.id ?? "off"}>
          <button
            type="button"
            aria-pressed={(subtitle?.id ?? null) === value}
            onClick={() => onChoose(subtitle)}
            className={`h-16 w-full truncate rounded-xl px-5 text-left text-xl active:bg-raised-strong focus-visible:outline-3 focus-visible:outline-interactive ${(subtitle?.id ?? null) === value ? "bg-raised font-semibold text-primary-strong" : "text-ink"}`}
          >
            {subtitle?.label ?? "Off"}
          </button>
        </li>
      ))}
    </ul>
  );
}
