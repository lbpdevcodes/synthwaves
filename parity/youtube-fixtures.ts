// What the parity sink answers as YouTube: made-up playlists and videos, so both apps import the same
// playlists without reaching Google. Items come two to a page, so every import reads several pages.
import { fakeYoutube, type FakePlaylist, type FakeVideo } from "../test/support/youtube.ts";

const THUMBS = "http://127.0.0.1:9137/vi";
const NOTE =
  "Provided to YouTube by Parity Records\n\nParity Anthem · Parity Band · Parity Guest\n\nParity Record\n\n℗ 1984 Parity Records";

const PLAYLISTS: Record<string, FakePlaylist> = {
  PLparityMix: {
    title: "Parity Road Trip",
    channel: "Parity Curator",
    items: [
      { id: "pNote000001", title: "Parity Anthem" },
      { id: "pParsed0001", title: "Parity Singer - Parity Hit (Official Video) [HD]" },
      { id: null, title: "Deleted video" },
      { id: "pBare000001", title: "Parity Late Night Jam" },
      { id: "pGone000001", title: "Private video" },
      { id: "pParsed0001", title: "Parity Singer - Parity Hit" },
    ],
  },
  PLparityRip: {
    title: "FULL ALBUM - Parity Sessions (Parity Trio) (1999)",
    channel: "Parity Uploader",
    thumbnail: `${THUMBS}/parity/hqdefault.jpg`,
    items: [
      { id: "pRip0000001", title: "Parity Opening" },
      { id: "pRip0000002", title: "Parity Closing" },
      { id: "pRip0000003", title: "Parity Encore" },
    ],
  },
  PLparityRipless: {
    title: "Parity Duo - Parity Live (Full Album)",
    channel: "Parity Uploader",
    thumbnail: `${THUMBS}/missing/hqdefault.jpg`,
    items: [{ id: "pLive000001", title: "Parity Live Song" }],
  },
  PLparityShow: {
    title: "Parity Talks Season One",
    channel: "Parity Talk Show",
    thumbnail: `${THUMBS}/show/hqdefault.jpg`,
    items: [
      { id: "pEp00000001", title: "Pilot" },
      { id: "pEp00000002", title: "Parity Visitor - Episode Two" },
      { id: "pEp00000003", title: "Episode Three (Official Audio)" },
    ],
  },
  PLparityLower: {
    title: "Parity Lower Mix",
    channel: "Parity Curator",
    items: [{ id: "pLower00001", title: "PARITY LOWER - Loud Song" }],
  },
  PLparityTaken: {
    title: "Parity Taken Mix",
    channel: "Parity Curator",
    items: [
      { id: "pTaken00001", title: "Parity Before - First Song" },
      { id: "pTaken00002", title: "Parity Ünïcode - Second Song" },
      { id: "pTaken00003", title: "Parity After - Third Song" },
    ],
  },
  PLparityEmpty: { title: "Parity Nothing Yet", channel: "Parity Nobody", items: [] },
};

const VIDEOS: Record<string, FakeVideo> = {
  pNote000001: { channel: "Parity Band - Topic", description: NOTE, duration: "PT4M5S" },
  pParsed0001: { channel: "ParitySingerVEVO", description: "Out now", duration: "PT3M30S" },
  pBare000001: { channel: "Parity Night Owl", duration: "PT1H2M3S" },
  pRip0000001: { channel: "Parity Uploader", duration: "PT5M" },
  pRip0000002: { channel: "Parity Uploader", duration: "PT4M" },
  pRip0000003: { channel: "Parity Uploader", duration: "P0D" },
  pLive000001: { channel: "Parity Uploader", duration: "PT7M" },
  pEp00000001: { channel: "Parity Talk Show", duration: "PT30M" },
  pEp00000002: { channel: "Parity Talk Show", duration: "PT31M" },
  pEp00000003: { channel: "Parity Talk Show" },
  pLower00001: { channel: "Parity Curator", duration: "PT2M" },
  pTaken00001: { channel: "Parity Curator", duration: "PT2M" },
  pTaken00002: { channel: "Parity Curator", duration: "PT2M" },
  pTaken00003: { channel: "Parity Curator", duration: "PT2M" },
};

export const youtube = fakeYoutube(PLAYLISTS, VIDEOS, {
  pageSize: 2,
  failures: {
    PLparityQuota: () => Response.json({ error: { message: "Parity quota exceeded." } }, { status: 403 }),
    PLparitySilent: () => Response.json({ error: {} }, { status: 403 }),
  },
});
