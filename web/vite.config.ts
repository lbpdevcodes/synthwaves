import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The React app builds into public/app/, which the Worker serves at / and the playlist pages once it
// has checked the session (src/web/app.tsx). Nothing else in public/ is touched.
export default defineConfig({
  root: import.meta.dirname,
  base: "/app/",
  plugins: [react(), tailwindcss()],
  build: { outDir: "../public/app", emptyOutDir: true },
});
