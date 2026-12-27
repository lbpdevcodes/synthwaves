import { vi } from "vitest";

// Counts D1 queries as Cloudflare does against its 1,000-per-invocation limit: each statement run
// on its own (first, all, run, raw) is one, and a batch is one however many statements it holds.
// Local D1 doesn't enforce the limit, so a test reads the count instead.
export function countQueries(db: D1Database): () => number {
  let count = 0;
  const targets = new WeakMap<object, D1PreparedStatement>();
  const wrap = (statement: D1PreparedStatement): D1PreparedStatement => {
    const proxy = new Proxy(statement, {
      get(target, property) {
        const value = Reflect.get(target, property, target);
        if (typeof value !== "function") return value;
        if (property === "bind") return (...args: unknown[]) => wrap(value.apply(target, args));
        if (["first", "all", "run", "raw"].includes(String(property)))
          return (...args: unknown[]) => {
            count++;
            return value.apply(target, args);
          };
        return value.bind(target);
      },
    });
    targets.set(proxy, statement);
    return proxy;
  };
  const prepare = db.prepare.bind(db);
  const batch = db.batch.bind(db);
  vi.spyOn(db, "prepare").mockImplementation((sql: string) => wrap(prepare(sql)));
  vi.spyOn(db, "batch").mockImplementation(((statements: D1PreparedStatement[]) => {
    count++;
    return batch(statements.map((statement) => targets.get(statement) ?? statement));
  }) as D1Database["batch"]);
  return () => count;
}
