// SubtitleText: SRT or WebVTT bytes as WebVTT. Reads UTF-8, UTF-16 with a byte order mark, or
// Windows-1252; rewrites SRT timings; drops <font> and {\an8} tags a browser would print.
export class Unreadable extends Error {}

const CUE_TIMING = /^(?:\d+:)?\d{2}:\d{2}[,.]\d{3} --> /m;
const TIMING = /^(\d+:\d{2}:\d{2}),(\d{3}) --> (\d+:\d{2}:\d{2}),(\d{3})/gm;
const UNSUPPORTED_MARKUP = /<\/?font[^>]*>|\{\\[^}]*\}/gi;
const BARE_AMPERSAND = /&(?!(?:[a-z]+|#\d+|#x[0-9a-f]+);)/gi;
const STRAY_LESS_THAN = /<(?!\/?[ibu]>)/g;

export function toWebVtt(bytes: Uint8Array): string {
  const text = decoded(bytes).replace(/\r\n?/g, "\n");
  if (!CUE_TIMING.test(text)) throw new Unreadable("no subtitle cues found");
  if (text.startsWith("WEBVTT")) return text;
  return (
    "WEBVTT\n\n" +
    text
      .replace(TIMING, "$1.$2 --> $3.$4")
      .replace(UNSUPPORTED_MARKUP, "")
      .replace(BARE_AMPERSAND, "&amp;")
      .replace(STRAY_LESS_THAN, "&lt;")
  );
}

const starts = (bytes: Uint8Array, mark: number[]) => mark.every((byte, at) => bytes[at] === byte);

function decoded(bytes: Uint8Array): string {
  if (starts(bytes, [0xef, 0xbb, 0xbf]))
    return new TextDecoder("utf-8", { fatal: false, ignoreBOM: true }).decode(bytes.slice(3));
  if (starts(bytes, [0xff, 0xfe])) return utf16(bytes.slice(2), true);
  if (starts(bytes, [0xfe, 0xff])) return utf16(bytes.slice(2), false);
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return windows1252(bytes);
  }
}

// Ruby's encode(invalid: :replace): an odd last byte or a lone surrogate becomes U+FFFD.
function utf16(bytes: Uint8Array, little: boolean): string {
  const units: number[] = [];
  for (let at = 0; at + 1 < bytes.length; at += 2) {
    units.push(little ? bytes[at]! | (bytes[at + 1]! << 8) : (bytes[at]! << 8) | bytes[at + 1]!);
  }
  let text = "";
  for (let at = 0; at < units.length; at++) {
    const unit = units[at]!;
    const next = units[at + 1];
    if (unit >= 0xd800 && unit <= 0xdbff && next !== undefined && next >= 0xdc00 && next <= 0xdfff) {
      text += String.fromCharCode(unit, next);
      at++;
    } else {
      text += unit >= 0xd800 && unit <= 0xdfff ? "�" : String.fromCharCode(unit);
    }
  }
  return bytes.length % 2 ? text + "�" : text;
}

// 0x80 to 0x9F, where Windows-1252 differs from Latin-1. 0 marks the five bytes it leaves undefined,
// which Ruby's encode(undef: :replace) turns into U+FFFD.
const HIGH = [
  0x20ac, 0, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0, 0x017d, 0, 0,
  0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0, 0x017e, 0x0178,
];

function windows1252(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => {
    if (byte < 0x80 || byte > 0x9f) return String.fromCharCode(byte);
    const code = HIGH[byte - 0x80]!;
    return code ? String.fromCharCode(code) : "�";
  }).join("");
}
