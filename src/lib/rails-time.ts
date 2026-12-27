// Rails stores datetime(6) columns as UTC text: "2026-11-11 10:00:59.987654".

// Time#iso8601 in UTC: whole seconds, truncated, ending in Z.
export const iso8601 = (stored: string) => `${stored.slice(0, 10)}T${stored.slice(11, 19)}Z`;

// Time#to_i: whole seconds since the epoch, truncated.
export const epochSeconds = (stored: string) => Math.trunc(Date.parse(iso8601(stored)) / 1000);

// Time#as_json in UTC, as render json: writes it: milliseconds, truncated, ending in Z. Rails leaves the
// fraction off a time with none.
export const iso8601Millis = (stored: string) =>
  `${stored.slice(0, 10)}T${stored.slice(11, 19)}.${(stored.slice(20, 23) || "").padEnd(3, "0")}Z`;

// Epoch milliseconds for a stored time.
export const storedMillis = (stored: string) => Date.parse(iso8601Millis(stored));

// A time as Rails stores it, to the microsecond (a Date holds milliseconds).
export const railsTimestamp = (date: Date) => `${date.toISOString().slice(0, 23).replace("T", " ")}000`;
