// Renders a response hash as XML the way synthwaves' SubsonicResponseFormatting#build_xml
// does with Builder::XmlMarkup: scalars become attributes, hashes and arrays become child
// elements, and an element always gets a closing tag.
import { RubyFloat } from "../lib/ruby";

type Scalar = string | number | boolean | RubyFloat | null | undefined;
export type XmlValue = Scalar | XmlHash | XmlValue[];
export interface XmlHash {
  [key: string]: XmlValue;
}

// Builder's XChar.encode: anything outside XML's Char production becomes U+FFFD, then & < > are escaped.
const FORBIDDEN = /[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu;

const escapeText = (text: string) =>
  text.replace(FORBIDDEN, "\ufffd").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const escapeAttribute = (text: string) =>
  escapeText(text).replaceAll("\n", "&#10;").replaceAll("\r", "&#13;").replaceAll('"', "&quot;");

const isNested = (value: XmlValue): value is XmlHash | XmlValue[] =>
  typeof value === "object" && value !== null && !(value instanceof RubyFloat);

const attributes = (hash: XmlHash) =>
  Object.entries(hash)
    .filter(([, value]) => !isNested(value))
    .map(([key, value]) => ` ${key}="${escapeAttribute(String(value ?? ""))}"`)
    .join("");

const children = (hash: XmlHash) =>
  Object.entries(hash)
    .filter(([, value]) => isNested(value))
    .map(([key, value]) => element(key, value))
    .join("");

function element(name: string, value: XmlValue): string {
  if (Array.isArray(value)) return value.map((item) => element(name, item)).join("");
  if (!isNested(value)) return `<${name}>${escapeText(String(value ?? ""))}</${name}>`;
  return `<${name}${attributes(value)}>${children(value)}</${name}>`;
}

export const toXmlDocument = (root: string, value: XmlHash) =>
  `<?xml version="1.0" encoding="UTF-8"?>${element(root, value)}`;
