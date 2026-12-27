import type { ReactNode } from "react";

// Every icon the app draws, on a 24 px grid. Each sits beside or inside something with a name, so all
// are hidden from a screen reader.
const filled = (path: string) =>
  function Icon({ className = "size-8" }: { className?: string }) {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true" className={`shrink-0 fill-current ${className}`}>
        <path d={path} />
      </svg>
    );
  };

const drawn = (shapes: ReactNode) =>
  function Icon({ className = "size-8" }: { className?: string }) {
    return (
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
        className={`shrink-0 fill-none stroke-current stroke-2 ${className}`}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {shapes}
      </svg>
    );
  };

export const PlayIcon = filled("M8 5.14v13.72a1 1 0 0 0 1.5.86l11-6.86a1 1 0 0 0 0-1.72l-11-6.86A1 1 0 0 0 8 5.14Z");
export const PauseIcon = filled("M7 4h3.5v16H7zM13.5 4H17v16h-3.5z");
export const PreviousIcon = filled("M6 5h2v14H6zM9.5 12 19 5v14z");
export const NextIcon = filled("M16 5h2v14h-2zM14.5 12 5 19V5z");

export const ShuffleIcon = drawn(
  <>
    <path d="M3 7h3.5c2 0 3 1 4 2.5l3 5c1 1.5 2 2.5 4 2.5H21" />
    <path d="M3 17h3.5c1.3 0 2.2-.4 3-1.2M14.5 8.2C15.3 7.4 16.2 7 17.5 7H21" />
    <path d="m18 4 3 3-3 3M18 14l3 3-3 3" />
  </>,
);
const loop = <path d="M17 3l3 3-3 3M4 11V9a3 3 0 0 1 3-3h13M7 21l-3-3 3-3M20 13v2a3 3 0 0 1-3 3H4" />;
export const RepeatIcon = drawn(loop);
export const RepeatOneIcon = drawn(
  <>
    {loop}
    <path d="M11 10.5 12.5 9.5v5" />
  </>,
);
export const QueueIcon = drawn(<path d="M4 6h16M4 12h10M4 18h10M18 12v6l3-3z" />);
export const BackIcon = drawn(<path d="m15 5-7 7 7 7" />);
export const DownIcon = drawn(<path d="m5 9 7 7 7-7" />);
export const CloseIcon = drawn(<path d="M6 6l12 12M18 6 6 18" />);

const heart = "M12 20.5S3.5 15.5 3.5 9.3A4.8 4.8 0 0 1 12 6.3a4.8 4.8 0 0 1 8.5 3C20.5 15.5 12 20.5 12 20.5Z";
export const HeartIcon = filled(heart);
export const HeartOutlineIcon = drawn(<path d={heart} />);
export const HomeIcon = drawn(<path d="M4 11 12 4l8 7v9h-5.5v-6h-5v6H4z" />);
export const SearchIcon = drawn(
  <>
    <circle cx="10.5" cy="10.5" r="6.5" />
    <path d="m15.5 15.5 5 5" />
  </>,
);
export const VideosIcon = drawn(
  <>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <path d="m10.5 9 4.5 3-4.5 3z" />
  </>,
);
export const SubtitlesIcon = drawn(
  <>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <path d="M7 15h4M14 15h3M7 11.5h2" />
  </>,
);
export const ArtistsIcon = drawn(
  <>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
  </>,
);
export const AlbumsIcon = drawn(
  <>
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="2.5" />
  </>,
);
export const PlaylistsIcon = drawn(
  <>
    <path d="M4 6h11M4 11h11M4 16h6" />
    <circle cx="16" cy="17" r="2.5" />
    <path d="M18.5 17V8l2.5 1" />
  </>,
);

export const SettingsIcon = drawn(
  <>
    <path d="M4 7h9M19 7h1M4 17h1M11 17h9" />
    <circle cx="16" cy="7" r="3" />
    <circle cx="8" cy="17" r="3" />
  </>,
);
