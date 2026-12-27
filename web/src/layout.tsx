import type { ComponentType } from "react";
import { NavLink, Outlet, ScrollRestoration } from "react-router";
import { AlbumsIcon, ArtistsIcon, HomeIcon, PlaylistsIcon, SearchIcon, VideosIcon } from "./components/icons";
import { PlayerBar } from "./player/player-bar";

const SECTIONS: { to: string; label: string; Icon: ComponentType<{ className?: string }> }[] = [
  { to: "/", label: "Home", Icon: HomeIcon },
  { to: "/playlists", label: "Playlists", Icon: PlaylistsIcon },
  { to: "/artists", label: "Artists", Icon: ArtistsIcon },
  { to: "/albums", label: "Albums", Icon: AlbumsIcon },
  { to: "/videos", label: "Videos", Icon: VideosIcon },
  { to: "/search", label: "Search", Icon: SearchIcon },
];

// The way around: a rail down the left, or tabs along the foot of a phone. Each item fills its share of
// the rail, so a short screen shrinks them all alike.
function Sections() {
  return (
    <nav
      aria-label="Library"
      className="flex bg-surface max-sm:h-18 sm:fixed sm:top-0 sm:bottom-(--player) sm:left-0 sm:w-26 sm:flex-col sm:justify-center"
    >
      {SECTIONS.map(({ to, label, Icon }) => (
        <NavLink
          key={to}
          to={to}
          end={to === "/"}
          className={({ isActive }) =>
            `flex min-w-0 flex-1 flex-col items-center justify-center gap-1 font-semibold active:bg-raised-strong focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-interactive max-sm:text-xs sm:max-h-28 sm:min-h-16 sm:text-lg/6 ${isActive ? "bg-raised text-primary-strong" : "text-muted"}`
          }
        >
          <Icon className="size-8" />
          {label}
        </NavLink>
      ))}
    </nav>
  );
}

export function Layout() {
  return (
    <div className="shell">
      <main className="mx-auto max-w-7xl px-4 sm:px-7">
        <Outlet />
      </main>
      <div className="fixed inset-x-0 bottom-0 z-10 bg-surface pb-[env(safe-area-inset-bottom)]">
        <PlayerBar />
        <Sections />
      </div>
      <ScrollRestoration />
    </div>
  );
}
