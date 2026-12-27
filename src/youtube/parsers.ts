// Rails' YouTube parsers, which read who performed a video and on which album from its own metadata.
// Ruby's regexps differ from JavaScript's in ways that matter here, so each pattern spells them out:
// \s is ASCII whitespace only (S), "." stops only at "\n" (ANY), "^" and "$" are line anchors (the m
// flag), and [[:alnum:]] is any letter, mark or decimal digit.
import { blank, strip } from "../lib/ruby";

const S = "[ \\t\\r\\n\\f\\v]";
const ANY = "[^\\n]";
const pattern = (source: string, flags = "") => new RegExp(source, flags);

// YoutubeUrlParser.extract_playlist_id: the list= parameter.
export function playlistIdIn(url: string | null): string | null {
  if (url === null || blank(url)) return null;
  return /[?&]list=([a-zA-Z0-9_-]+)/.exec(url)?.[1] ?? null;
}

// YoutubeMetadataEnricher
const BRACKET_NOISE = pattern(`${S}*\\[${ANY}*?\\]`, "g");
const PAREN_NOISE = pattern(
  `${S}*\\((?:official${S}+(?:video|audio|music${S}+video|lyric${S}+video)|lyrics?|audio|video|music${S}+video|hd|hq|4k|visuali[sz]er|clip${S}+officiel|remastered(?:${S}+\\d{4})?)${S}*\\)`,
  "gi",
);
const TRAILING_NOISE = pattern(
  `${S}*[-|]?${S}*(?:official${S}+(?:video|audio|music${S}+video|lyric${S}+video)|lyrics?|hd|hq|4k)${S}*$`,
  "gim",
);

// YoutubeMetadataEnricher.clean_for_search: every parenthesis and bracket, and trailing noise, gone.
const ALL_PARENS_AND_BRACKETS = pattern(`${S}*(?:\\[${ANY}*?\\]|\\(${ANY}*?\\))`, "g");
export const cleanForSearch = (text: string | null) =>
  strip((text ?? "").replace(ALL_PARENS_AND_BRACKETS, "").replace(TRAILING_NOISE, ""));

export type Source = "parsed" | "playlist" | "channel";
export interface Enriched {
  artist: string;
  title: string;
  source: Source;
}

// The video title is the best signal ("Artist - Title"), the playlist title the next best (a full-album
// rip), and the channel a last resort.
export function enrich(input: {
  title: string | null;
  channelName: string | null;
  playlistTitle: string | null;
}): Enriched {
  const title = strip(input.title ?? "");
  const channelName = strip(input.channelName ?? "");
  const cleaned = strip(title.replace(BRACKET_NOISE, "").replace(PAREN_NOISE, "").replace(TRAILING_NOISE, ""));
  const presentOr = (text: string) => (blank(text) ? title : text);

  if (cleaned.includes(" - ")) {
    const split = cleaned.indexOf(" - ");
    const [artist, rest] = [strip(cleaned.slice(0, split)), strip(cleaned.slice(split + 3))];
    if (!blank(artist) && !blank(rest)) return { artist, title: rest, source: "parsed" };
  }
  const fromPlaylist = playlistArtist(input.playlistTitle);
  if (fromPlaylist !== null && !blank(fromPlaylist))
    return { artist: fromPlaylist, title: presentOr(cleaned), source: "playlist" };
  return { artist: blank(channelName) ? "Unknown Artist" : channelName, title: presentOr(cleaned), source: "channel" };
}

// YoutubePlaylistArtist: the artist a playlist title names, or null whenever it names none.
const LEADING_LABEL = pattern(
  `^(?:full${S}+album|full${S}+cd|album${S}+completo|álbum${S}+completo|disco${S}+completo)${S}*[-–—:|]${S}*`,
  "i",
);
const DESCRIPTOR = pattern(
  `^(?:\\d{4}|(?:the${S}+)?(?:greatest|best)${S}+(?:hits|of)|full${S}+album|full${S}+cd|album|álbum|disco|completo|lyrics?|lyric|audio|videos?|mix|playlist|hits|remastered|hd|hq|4k)(?:${S}+\\w+)*$`,
  "i",
);

export function playlistArtist(playlistTitle: string | null): string | null {
  const title = strip(playlistTitle ?? "");
  if (blank(title)) return null;
  if (LEADING_LABEL.test(title))
    return [...title.matchAll(/\(([^)]+)\)/g)].map((match) => accept(match[1]!)).find((name) => name !== null) ?? null;
  const candidate =
    pattern(`^([^-(]+?)${S}+-${S}+`).exec(title)?.[1] ?? pattern(`^([^(]+?)${S}*\\(`).exec(title)?.[1] ?? null;
  return accept(candidate ?? "");
}

function accept(candidate: string): string | null {
  const name = strip(candidate);
  return Array.from(name).length < 2 || DESCRIPTOR.test(name) ? null : name;
}

// YoutubeReleaseNote: the "Provided to YouTube by" credit block of a Topic upload. The credit line is
// the song, then its performers (the first is the artist), the next line the album; the year is the
// first ℗ year, else the "Released on" year, when it falls between 1900 and next year.
export interface ReleaseNote {
  title: string;
  artist: string;
  album: string | null;
  year: number | null;
}

export function releaseNote(description: string | null, currentYear: number): ReleaseNote | null {
  const lines = (description ?? "")
    .split("\n")
    .map(strip)
    .filter((line) => line !== "");
  if (!(lines[0] ?? "").startsWith("Provided to YouTube by")) return null;
  const year =
    [/℗ (\d{4})(?!\d)/, /^Released on: (\d{4})-/m]
      .map((found) => Number(found.exec(description!)?.[1] ?? NaN))
      .find((value) => value >= 1900 && value <= currentYear + 1) ?? null;
  const [title, artist] = (lines[1] ?? "").split(" · ");
  if (artist === undefined || blank(artist)) return null;
  return { title: title!, artist, album: lines[2] ?? null, year };
}

// YoutubeTrackAttribution: the release note when there is one, else the parsed title, tiered by how
// far it can be trusted. The playlist is the album only for a full-album rip.
export type Tier = "release_note" | "channel_confirmed" | "title_only" | "playlist" | "channel";
export interface Attribution {
  artist: string;
  title: string;
  album: string | null;
  year: number | null;
  tier: Tier;
}

export function attribute(
  input: { title: string | null; description: string | null; channelName: string | null; playlistTitle: string | null },
  currentYear: number,
): Attribution {
  const note = releaseNote(input.description, currentYear);
  if (note) return { ...note, tier: "release_note" };

  const channel = input.channelName ?? "";
  const parsed = enrich({
    title: input.title,
    channelName: channel.endsWith(" - Topic") ? channel.slice(0, -" - Topic".length) : channel,
    playlistTitle: input.playlistTitle,
  });
  const credit = (tier: Tier, album: string | null = null) => ({
    artist: parsed.artist,
    title: parsed.title,
    album,
    year: null,
    tier,
  });
  if (parsed.source === "playlist") return credit("playlist", input.playlistTitle);
  if (parsed.source === "channel") return credit("channel");
  const artist = squash(parsed.artist);
  const confirmed = Array.from(artist).length >= 3 && squash(channel).includes(artist);
  return credit(confirmed ? "channel_confirmed" : "title_only");
}

const squash = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{M}\p{Nd}]/gu, "");
