// Marcel 1.1.0, the gem Active Storage names an upload's type with (Marcel::MimeType.for), over its own
// tables (marcel-tables.json, from scripts/marcel-tables.rb).
import tables from "./marcel-tables.json";

// [first offset, last offset (a range) or null, the bytes as latin-1 text or null, nested matches]
type Match = [number, number | null, string | null, Match[]?];
const MAGIC = tables.magic as [string, Match[]][];
const EXTENSIONS: Record<string, string> = tables.extensions;
const PARENTS: Record<string, string[]> = tables.parents;
const BINARY = "application/octet-stream";

export interface Upload {
  bytes?: Uint8Array;
  name?: string;
  declared?: string | null;
}

// The first of the bytes' type, the declared type and the name's type, moved on to any later one that
// is a child of it (most_specific_type); binary when none says anything.
export function contentType({ bytes, name, declared }: Upload): string {
  const candidates = [
    bytes && byBytes(bytes),
    declaredType(declared),
    name === undefined ? null : byName(name),
    BINARY,
  ];
  return [...new Set(candidates.filter((type): type is string => !!type))].reduce((type, candidate) =>
    isChild(candidate, type) ? candidate : type,
  );
}

// Marcel::Magic.by_magic: the first type whose matches find their bytes at their offset, or anywhere in
// their range; a match with nested matches needs one of those too.
export function byBytes(bytes: Uint8Array): string | null {
  const head = latin1(bytes.subarray(0, tables.window));
  return MAGIC.find(([, matches]) => matchesAny(head, matches))?.[0].toLowerCase() ?? null;
}

function matchesAny(head: string, matches: Match[]): boolean {
  return matches.some(([first, last, value, children]) => {
    if (value === null) return false;
    const found =
      last === null
        ? head.slice(first, first + value.length) === value
        : first < head.length && head.slice(first, last + value.length).includes(value);
    return found && (!children || matchesAny(head, children));
  });
}

// Marcel::Magic.by_path: the type of the name's extension, as File.extname finds it.
function byName(name: string): string | null {
  const extension = extname(name).toLowerCase();
  return EXTENSIONS[extension.startsWith(".") ? extension.slice(1) : extension]?.toLowerCase() ?? null;
}

// File.extname: from the base name's last dot, after any leading dots; "." for a name ending in one.
function extname(path: string): string {
  const base = path.replace(/\/+$/, "").split("/").at(-1)!.replace(/^\.+/, "");
  const dot = base.lastIndexOf(".");
  return dot < 0 ? "" : base.slice(dot);
}

// parse_media_type: lower-cased, cut at the first ; , or space, and a type only with a slash. Binary
// counts as no type.
function declaredType(declared: string | null | undefined): string | null {
  const type = declared?.toLowerCase().split(/[;,\s]/, 1)[0];
  return type?.includes("/") && type !== BINARY ? type : null;
}

const isChild = (child: string, parent: string): boolean =>
  child === parent || (PARENTS[child] ?? []).some((next) => isChild(next, parent));

function latin1(bytes: Uint8Array): string {
  let text = "";
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return text;
}
