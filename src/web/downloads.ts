import { Hono } from "hono";

// The desktop app works with any library, so its builds aren't a library's own to serve.
const LATEST = "https://github.com/lbpdevcodes/synthwaves-desktop/releases/latest";

export const downloads = new Hono();

downloads.get("/download", (c) => c.redirect(LATEST, 302));
downloads.get("/download/:platform", (c) => c.redirect(LATEST, 302));
