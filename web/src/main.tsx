import { QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router";
import { SignedOut, signInAgain } from "./api";
import { Layout } from "./layout";
import { AlbumPage } from "./pages/album";
import { AlbumsPage } from "./pages/albums";
import { ArtistPage } from "./pages/artist";
import { ArtistsPage } from "./pages/artists";
import { HomePage } from "./pages/home";
import { NowPlayingPage } from "./pages/now-playing";
import { PlaylistPage } from "./pages/playlist";
import { PlaylistsPage } from "./pages/playlists";
import { SearchPage } from "./pages/search";
import { ShowPage } from "./pages/show";
import { VideoPage } from "./pages/video";
import { VideosPage } from "./pages/videos";
import { PlayerProvider } from "./player/player";
import "./styles.css";

const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError: (error) => error instanceof SignedOut && signInAgain() }),
  // The library changes through other clients, so a page shows what it has at once and reads again
  // behind it after five minutes. Keeping an hour's pages makes Back instant.
  defaultOptions: {
    queries: {
      retry: (count, error) => !(error instanceof SignedOut) && count < 2,
      staleTime: 5 * 60_000,
      gcTime: 60 * 60_000,
    },
  },
});

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: "/", element: <HomePage /> },
      { path: "/playlists", element: <PlaylistsPage /> },
      { path: "/playlists/:id", element: <PlaylistPage /> },
      { path: "/artists", element: <ArtistsPage /> },
      { path: "/artists/:id", element: <ArtistPage /> },
      { path: "/albums", element: <AlbumsPage /> },
      { path: "/albums/:id", element: <AlbumPage /> },
      { path: "/videos", element: <VideosPage /> },
      { path: "/shows/:id", element: <ShowPage /> },
      { path: "/search", element: <SearchPage /> },
    ],
  },
  { path: "/now-playing", element: <NowPlayingPage /> },
  { path: "/videos/:id", element: <VideoPage /> },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <PlayerProvider>
        <RouterProvider router={router} />
      </PlayerProvider>
    </QueryClientProvider>
  </StrictMode>,
);
