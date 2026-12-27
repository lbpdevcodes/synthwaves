// The React app's pages. The Worker answers each with the app's shell, so a reload stays on the page,
// and signing in returns to one of these and nowhere else.
export const APP_PAGES = [
  "/",
  "/now-playing",
  "/playlists",
  "/playlists/:id",
  "/artists",
  "/artists/:id",
  "/albums",
  "/albums/:id",
  "/search",
  "/videos",
  "/videos/:id",
  "/shows/:id",
];

const PATTERN = new RegExp(`^(${APP_PAGES.map((page) => page.replaceAll(":id", "\\w+")).join("|")})$`);

export const isAppPage = (path: string) => PATTERN.test(path);
