import { basename as filenameOf } from "node:path";
import { basename, downcase } from "../../src/lib/ruby.ts";
import type { VideoFields } from "./video-importer.ts";

// What a video's file name says about it: its title, its episode, and whether it is only a sample.

const YEAR = /^[([]?(19|20)\d\d[)\]]?$/;
const QUALITY = /^[([]?(\d{3,4}p|bluray|brrip|bdrip|web-?dl|webrip|hdtv|dvdrip|x26[45]|h\.?26[45]|hevc)[)\]]?$/i;
const EDITIONS = ["extended", "cut", "unrated", "remastered", "proper", "directors", "theatrical", "repack"];
const SMALL_WORDS = ["a", "an", "and", "at", "for", "in", "of", "on", "or", "the", "to", "with"];

// The words before the release year, or before the first quality tag when there is no year:
// Dazed.and.Confused.1993.1080p.BluRay.x264-GalaxyRG.mkv is "Dazed and Confused".
export function titleFrom(path: string): string {
  const words = nameOf(path)
    .split(/[ ._]+/)
    .filter((word) => word !== "");
  const title = withoutEditions(words.slice(0, titleLength(words)));
  return (title.length ? title : words).map(styled).join(" ");
}

// The last year ahead of the quality tags ends the title. A year that opens the name is the title
// itself (1917).
function titleLength(words: string[]): number {
  const tag = words.findIndex((word) => QUALITY.test(word));
  const tags = tag === -1 ? words.length : tag;
  const year = words.slice(0, tags).findLastIndex((word) => YEAR.test(word));
  return year > 0 ? year : tags;
}

const withoutEditions = (words: string[]) =>
  words.slice(0, words.findLastIndex((word) => !EDITIONS.includes(downcase(word))) + 1);

function styled(word: string, at: number): string {
  const lower = downcase(word);
  if (at > 0 && SMALL_WORDS.includes(lower)) return lower;
  return word === lower ? word.charAt(0).toUpperCase() + word.slice(1) : word;
}

export type Episode = Pick<VideoFields, "season_number" | "episode_number">;

export const sameEpisode = (a: Episode, b: Episode): boolean =>
  a.season_number === b.season_number && a.episode_number === b.episode_number;

// S01E02, S01.E02, S01 E02 or S01_E02; and 2x05 only as a word of its own with a two-digit episode, so a
// picture size (1920x1080) or an aspect ratio (16x9) is no episode.
const EPISODES = [/S(\d+)[ ._]?E(\d+)/i, /(?<![a-z0-9])(\d{1,2})x(\d{2,3})(?![a-z0-9])/i];

// Both numbers or neither: a lone number is too often part of a title (12.Angry.Men).
export const episodeIn = (path: string): Episode => episodeNamed(nameOf(path));

export function episodeNamed(name: string): Episode {
  const match = EPISODES.map((pattern) => pattern.exec(name)).find((found) => found !== null);
  return match ? { season_number: Number(match[1]), episode_number: Number(match[2]) } : {};
}

// A release's sample clip: its name ends with the word "sample" (Heat.1995.1080p-GRP-Sample.mkv).
export const isSampleClip = (path: string): boolean => /(^|[ ._-])sample[ ._-]*$/i.test(nameOf(path));

const nameOf = (path: string) => basename(filenameOf(path));
