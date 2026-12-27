import { basename } from "../lib/ruby";

const YEAR = /^[([]?((?:19|20)\d\d)[)\]]?$/;
const QUALITY = /^[([]?(\d{3,4}p|bluray|brrip|bdrip|web-?dl|webrip|hdtv|dvdrip|x26[45]|h\.?26[45]|hevc)[)\]]?$/i;

// ReleaseYear.from: the last year among a release name's words ahead of its quality tags, never the
// first word (1917.2019 is 2019).
export function releaseYear(filename: string): number | null {
  const words = basename(filename)
    .split(/[ ._]+/)
    .filter((word) => word !== "");
  const tags = words.findIndex((word) => QUALITY.test(word));
  const at = (tags === -1 ? words : words.slice(0, tags)).findLastIndex((word) => YEAR.test(word));
  return at > 0 ? Number(YEAR.exec(words[at]!)![1]) : null;
}

// Video.release_years: the years a video can have.
export const releaseYears = () => ({ first: 1888, last: new Date().getUTCFullYear() + 5 });
