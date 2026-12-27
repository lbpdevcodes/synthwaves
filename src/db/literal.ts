// A value written into SQL the way Active Record's SQLite adapter quotes it. The statements copied
// from Rails carry their values as literals, as Rails sends them: SQLite plans a bound LIKE pattern
// differently from a literal one, and the plan decides the order of rows with no ORDER BY.
export function literal(value: string | number | null): string {
  if (value === null) return "NULL";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError(`not a SQL number: ${value}`);
    return String(value);
  }
  // SQLite's tokenizer ends a string at NUL, so Rails fails on one too.
  if (value.includes("\0")) throw new TypeError("a SQL string can't hold NUL");
  return `'${value.replaceAll("'", "''")}'`;
}
