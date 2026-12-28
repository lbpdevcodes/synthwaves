import { raw } from "hono/html";
import type { Child } from "hono/jsx";

export const SOURCE = "https://github.com/lbpdevcodes/synthwaves";
export const NEW_TAB = { target: "_blank", rel: "noopener" };

interface About {
  origin: string;
  path: string;
  title: string;
  summary: string;
}

// A page of synthwaves.fm's own, for anyone to read: plain HTML, with no script. Its styles and pictures are in
// public/landing/.
export const SitePage = ({ children, ...about }: About & { children: Child }) => (
  <>
    {raw("<!DOCTYPE html>")}
    <html lang="en">
      <Head {...about} />
      <body>
        {children}
        <footer>
          <p>synthwaves.fm is open source, under the MIT license.</p>
          <a href="/privacy">Privacy</a>
        </footer>
      </body>
    </html>
  </>
);

const Head = ({ origin, path, title, summary }: About) => (
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="theme-color" content="#0a0a1a" />
    <title>{title}</title>
    <meta name="description" content={summary} />
    <meta property="og:title" content={title} />
    <meta property="og:description" content={summary} />
    <meta property="og:image" content={`${origin}/landing/card.jpg`} />
    <meta property="og:url" content={`${origin}${path}`} />
    <meta name="twitter:card" content="summary_large_image" />
    <link rel="icon" href="/landing/icon.svg" type="image/svg+xml" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="" />
    <link
      rel="stylesheet"
      href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600;800&family=Figtree:wght@400;600&display=swap"
    />
    <link rel="stylesheet" href="/landing/landing.css" />
  </head>
);
