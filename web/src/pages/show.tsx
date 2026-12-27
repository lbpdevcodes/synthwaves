import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { BackButton, Choices, PlayButton } from "../components/buttons";
import { Loaded, Note } from "../components/page";
import { VideoPicture } from "../components/tiles";
import { showQuery, type Show, type VideoEntry } from "../library";
import { episodeLabel, episodeToPlay, seasonsOf, seasonToOpen } from "../videos";
import { length } from "../words";

export function ShowPage() {
  const { id } = useParams();
  const show = useQuery(showQuery(id!));
  return (
    <Loaded query={show} what="this show">
      {(data) => <ShowDetails key={data.id} show={data} />}
    </Loaded>
  );
}

// A show opens at the season watched last, with one button for the episode that comes next.
function ShowDetails({ show: { name, videos } }: { show: Show }) {
  const navigate = useNavigate();
  const [season, setSeason] = useState(() => seasonToOpen(videos));
  const seasons = seasonsOf(videos);
  const next = episodeToPlay(videos);

  return (
    <>
      <header className="pt-6 pb-6">
        <div className="flex items-start gap-5">
          <BackButton to="/videos" />
          <h1 className="line-clamp-2 min-w-0 flex-1 pb-1 font-display text-5xl font-semibold text-ink">{name}</h1>
        </div>
        {next && (
          <div className="mt-4 sm:pl-21">
            <PlayButton onClick={() => navigate(`/videos/${next.id}`)}>
              <span className="truncate">
                {next.position > 0 ? "Continue" : "Play"} {episodeLabel(next).toLowerCase() || next.title}
              </span>
            </PlayButton>
          </div>
        )}
      </header>
      {seasons.length > 1 && <Seasons seasons={seasons} value={season} onChoose={setSeason} />}
      {videos.length === 0 && <Note>Nothing here is ready to watch yet.</Note>}
      <ul className="-mx-3 grid lg:grid-cols-2">
        {videos
          .filter((video) => video.season === season)
          .map((video) => (
            <li key={video.id} className="min-w-0">
              <EpisodeRow video={video} />
            </li>
          ))}
      </ul>
    </>
  );
}

function Seasons({
  seasons,
  value,
  onChoose,
}: {
  seasons: (number | null)[];
  value: number | null;
  onChoose(season: number | null): void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pb-5">
      <h2 className="text-xl font-semibold text-muted">Season</h2>
      <Choices
        label="Season"
        wrap
        options={seasons.map((season) => ({ value: String(season), label: season ?? "Other" }))}
        value={String(value)}
        onChoose={(season) => onChoose(season === "null" ? null : Number(season))}
      />
    </div>
  );
}

function EpisodeRow({ video }: { video: VideoEntry }) {
  const label = episodeLabel({ season: null, episode: video.episode });
  const left = video.position > 0 && video.duration ? `${length(video.duration - video.position)} left` : null;
  return (
    <Link
      to={`/videos/${video.id}`}
      className="flex items-center gap-4 rounded-xl p-3 active:bg-raised-strong focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-interactive"
    >
      <VideoPicture video={video} className="w-36 rounded-lg" />
      <span className="min-w-0">
        <span className="line-clamp-2 text-xl/7 font-medium text-ink">{video.title}</span>
        <span className="block truncate text-lg text-muted">
          {[label, video.finished ? "watched" : (left ?? length(video.duration ?? 0))].filter(Boolean).join(", ")}
        </span>
      </span>
    </Link>
  );
}
