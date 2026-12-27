import { RubyFloat, blank, numberText, toF, toI } from "../lib/ruby";
import { RailsCrash, type Scalar } from "./rails-params";

// ActiveModel::Type::String#cast, how a param becomes a string attribute: true is "t", false "f",
// a number its Ruby text (numberText). A file's text in Rails holds a memory address, so here it is
// the file's name.
export function castText(value: Scalar): string | null {
  if (value === null || typeof value === "string") return value;
  if (typeof value === "boolean") return value ? "t" : "f";
  if (typeof value === "number") return numberText(value);
  return value.name;
}

// ActiveModel::Type::Integer#cast, how a param becomes an integer attribute: true is 1, false 0, a number
// truncated, a blank string nil, and any other string Ruby's to_i ("1999x" is 1999, "abc" 0). A file's
// to_i raises and is rescued, so it is nil. Past 2**53 a number loses digits here, which it doesn't in Rails.
export function castInteger(value: Scalar): number | null {
  if (value === null || value instanceof File) return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "number") return Math.trunc(value);
  return blank(value) ? null : toI(value);
}

// ActiveModel::Type::Float#cast: true is 1.0, false 0.0, a blank string nil, "Infinity", "-Infinity"
// and "NaN" those values, and any other string Ruby's to_f. A file has no to_f, so Rails raises.
export function castFloat(value: Scalar): number | null {
  if (value === null) return null;
  if (value instanceof File) throw new RailsCrash("undefined method 'to_f' for an uploaded file");
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "number") return value;
  if (blank(value)) return null;
  return NON_FINITE.get(value) ?? toF(value);
}

const NON_FINITE = new Map([
  ["Infinity", Infinity],
  ["-Infinity", -Infinity],
  ["NaN", NaN],
]);

// A Float attribute as the sqlite3 adapter binds it: a value that isn't finite is stored as its text.
export const storedFloat = (value: number | null): number | string | null =>
  value === null || Number.isFinite(value) ? value : new RubyFloat(value).toString();
