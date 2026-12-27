// Ruby semantics the Rails responses depend on, ported exactly.

// Hash#compact: drops only nil values. "", 0 and false stay.
export function compact<T extends Record<string, unknown>>(hash: T): T {
  return Object.fromEntries(Object.entries(hash).filter(([, value]) => value !== null && value !== undefined)) as T;
}

// Enumerable#sum over floats: Kahan-Babuska compensated summation, as Ruby's enum.c does it,
// so a sum that truncates next (an album's duration) lands on the same whole number.
export function floatSum(values: number[]): number {
  let sum = 0;
  let compensation = 0;
  for (const value of values) {
    const total = sum + value;
    compensation += Math.abs(sum) >= Math.abs(value) ? sum - total + value : value - total + sum;
    sum = total;
  }
  return sum + compensation;
}

// String#to_i: leading whitespace, a sign, then digits (single underscores allowed between
// them); anything else ends the number, and no digits at all is 0. "995abc" and "995.0" are 995.
export function toI(text: string | undefined): number {
  const match = /^[ \t\n\v\f\r]*([+-]?\d+(?:_\d+)*)/.exec(text ?? "");
  return match ? Number(match[1]!.replaceAll("_", "")) : 0;
}

// String#to_f: the number a string starts with, after ASCII whitespace, single underscores between
// digits allowed; 0.0 when it starts with none. Past the Float range it is Infinity, as in Ruby.
export function toF(text: string): number {
  const digits = String.raw`\d+(?:_\d+)*`;
  const match = new RegExp(String.raw`^[\t\n\v\f\r ]*([+-]?)(${digits})?(?:\.(${digits}))?`).exec(text)!;
  const [whole, sign, integer, fraction] = match;
  if (integer === undefined && fraction === undefined) return 0;
  const exponent = new RegExp(String.raw`^[eE]([+-]?${digits})`).exec(text.slice(whole.length))?.[1] ?? "0";
  return Number(`${sign}${integer ?? "0"}.${fraction ?? "0"}e${exponent}`.replaceAll("_", ""));
}

// ActiveModel::Type::Integer#serialize, which is how a WHERE binds a param: a string that doesn't
// start like a number (blank included) is nil, so `folder_id = NULL` matches nothing; else to_i.
export function integerForWhere(text: string): number | null {
  return /^[ \t\n\v\f\r]*[+-]?\d/.test(text) ? toI(text) : null;
}

// A Float column's value, which Rails writes with Float#to_s: 1289.0, 1.0e+15, 2.5e-07. JSON keeps
// the plain number, which parses the same.
export class RubyFloat {
  readonly value: number;

  constructor(value: number) {
    this.value = value;
  }

  toJSON(): number {
    return this.value;
  }

  // Shortest round-trip digits, in fixed form for exponents -4 to 14 and exponent form otherwise.
  toString(): string {
    if (!Number.isFinite(this.value))
      return Number.isNaN(this.value) ? "NaN" : this.value > 0 ? "Infinity" : "-Infinity";
    if (this.value === 0) return Object.is(this.value, -0) ? "-0.0" : "0.0";
    const [mantissa, power] = Math.abs(this.value).toExponential().split("e");
    const digits = mantissa!.replace(".", "");
    const exponent = Number(power);
    const sign = this.value < 0 ? "-" : "";
    if (exponent < -4 || exponent > 14) {
      const fraction = digits.slice(1) || "0";
      return `${sign}${digits[0]}.${fraction}e${exponent < 0 ? "-" : "+"}${String(Math.abs(exponent)).padStart(2, "0")}`;
    }
    if (exponent < 0) return `${sign}0.${"0".repeat(-exponent - 1)}${digits}`;
    const whole = digits.slice(0, exponent + 1).padEnd(exponent + 1, "0");
    return `${sign}${whole}.${digits.slice(exponent + 1) || "0"}`;
  }
}

// String#blank?: empty or only /[[:space:]]/, Unicode's White_Space. That has NEL (U+0085), and not
// the byte order mark (U+FEFF) that JavaScript's \s and trim() count.
export const blank = (text: string): boolean =>
  /^[\t\n\v\f\r \u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]*$/.test(text);

// Integer#to_s or Float#to_s for a number parsed from JSON. JSON.parse reads 5.0 as 5, so a whole
// Float prints "5" here where Ruby prints "5.0".
export const numberText = (value: number): string =>
  Number.isInteger(value) ? String(value) : new RubyFloat(value).toString();

// String#presence: nil for a blank string.
export const presence = (text: string | null | undefined): string | null =>
  text === null || text === undefined || blank(text) ? null : text;

// String#strip under Ruby 4.0: ASCII whitespace and NULs, from both ends; no other Unicode space.
export const strip = (text: string): string => text.replace(/^[\0\t\n\v\f\r ]+|[\0\t\n\v\f\r ]+$/g, "");

// String#downcase: Unicode's full lowercase mapping for each character on its own. toLowerCase on the
// whole string would write a final sigma ("ΣΑΣ" as "σας"), which Ruby doesn't.
export const downcase = (text: string): string => Array.from(text, (char) => char.toLowerCase()).join("");

// text.split(",").map(&:strip): String#split drops trailing empty fields (so "" and "," give none).
export function splitStripped(text: string, separator: string): string[] {
  const fields = text.split(separator);
  while (fields.length && fields.at(-1) === "") fields.pop();
  return fields.map(strip);
}

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

// String#unpack1("m") (Base64.decode64), as pack.c reads it: a character outside the alphabet is
// skipped, an "=" in a group's third or fourth place ends the text, and a short last group gives the
// bytes it has.
export function decode64(text: string): Uint8Array {
  const values = [...new TextEncoder().encode(text)].map((byte) => ({
    value: BASE64.indexOf(String.fromCharCode(byte)),
    pad: byte === 0x3d,
  }));
  const bytes: number[] = [];
  let at = 0;
  const next = (stopAtPad: boolean): number | null => {
    while (at < values.length && values[at]!.value < 0) {
      if (stopAtPad && values[at]!.pad) return null;
      at++;
    }
    return at < values.length ? values[at++]!.value : null;
  };
  for (;;) {
    const a = next(false);
    const b = a === null ? null : next(false);
    const c = b === null ? null : next(true);
    const d = c === null ? null : next(true);
    if (a === null || b === null) break;
    bytes.push(((a << 2) | (b >> 4)) & 0xff);
    if (c === null) break;
    bytes.push(((b << 4) | (c >> 2)) & 0xff);
    if (d === null) break;
    bytes.push(((c << 6) | d) & 0xff);
  }
  return new Uint8Array(bytes);
}

// Array#to_sentence: "A", "A and B", "A, B, and C".
export function toSentence(items: string[]): string {
  if (items.length < 3) return items.join(" and ");
  return `${items.slice(0, -1).join(", ")}, and ${items.at(-1)}`;
}

// ActiveStorage::Filename#extension_with_delimiter (File.extname): the last ".x", never a leading dot.
export const extname = (filename: string): string => /(?<=[^.])\.[^.]*$/.exec(filename)?.[0] ?? "";

// ActiveStorage::Filename#base: the name without its extension.
export const basename = (filename: string): string => filename.slice(0, filename.length - extname(filename).length);
