import { APPROXIMATIONS } from "./approximations";

// The Content-Disposition Active Storage signs into a blob's URL (S3Service#content_disposition_with):
// ActionDispatch::Http::ContentDisposition.format over ActiveStorage::Filename#sanitized.
export function contentDisposition(disposition: "inline" | "attachment", filename: string): string {
  const name = sanitized(filename);
  return `${disposition}; filename="${percentEscape(transliterate(name), TRADITIONAL)}"; filename*=UTF-8''${percentEscape(name, RFC_5987)}`;
}

// Invalid UTF-8 becomes U+FFFD, the ends are stripped, and characters a file system or header would
// choke on become "-".
// ActiveStorage::Filename#sanitized, which is also Filename#to_s.
export const sanitized = (filename: string) =>
  filename
    .toWellFormed()
    .replace(/^[\0\t\n\v\f\r ]+|[\0\t\n\v\f\r ]+$/g, "")
    .replace(/[‮%$|:;/<>?*"\t\r\n\\]/g, "-");

// I18n.transliterate: each non-ASCII character becomes its approximation, or "?".
const transliterate = (text: string) =>
  text.replace(/[\u0080-\u{10FFFF}]/gu, (char) => APPROXIMATIONS.get(char) ?? "?");

const TRADITIONAL = /[^ A-Za-z0-9!#$+.^_`|~-]/gu;
const RFC_5987 = /[^A-Za-z0-9!#$&+.^_`|~-]/gu;

const percentEscape = (text: string, pattern: RegExp) =>
  text.replace(pattern, (char) =>
    [...new TextEncoder().encode(char)].map((byte) => `%${byte.toString(16).toUpperCase().padStart(2, "0")}`).join(""),
  );
