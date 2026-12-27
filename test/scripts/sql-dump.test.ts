import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { insertStatements, sequenceStatements, sqlLiteral } from "../../src/lib/sql-dump.ts";

const run = async (statements: string[]) => {
  for (const statement of statements) await env.DB.prepare(statement).run();
};

const bytes = (text: string) => new TextEncoder().encode(text).length;

beforeEach(async () => {
  await env.DB.prepare("DROP TABLE IF EXISTS notes").run();
  await env.DB.prepare("CREATE TABLE notes (id integer PRIMARY KEY, body text, score real, data blob)").run();
});

describe("sqlLiteral", () => {
  it("doubles single quotes inside strings", () => {
    expect(sqlLiteral("Guns N' Roses")).toBe("'Guns N'' Roses'");
  });

  it("writes NULL, numbers and bigints bare", () => {
    expect([sqlLiteral(null), sqlLiteral(42), sqlLiteral(-1.5), sqlLiteral(9007199254740993n)]).toEqual([
      "NULL",
      "42",
      "-1.5",
      "9007199254740993",
    ]);
  });

  it("writes bytes as a hex blob", () => {
    expect(sqlLiteral(new Uint8Array([0, 171, 255]))).toBe("X'00abff'");
  });
});

describe("insertStatements", () => {
  const columns = ["id", "body", "score", "data"];

  it("puts rows that fit into one INSERT", () => {
    const statements = insertStatements("notes", columns, [
      [1, "one", 1.5, null],
      [2, "two", null, null],
    ]);

    expect(statements).toEqual([
      `INSERT INTO "notes" ("id", "body", "score", "data") VALUES (1, 'one', 1.5, NULL), (2, 'two', NULL, NULL);`,
    ]);
  });

  it("starts a new INSERT before a statement would pass the byte limit", () => {
    const rows = Array.from({ length: 50 }, (_, i) => [i + 1, "x".repeat(40), null, null]);

    const statements = insertStatements("notes", columns, rows, { maxBytes: 500 });

    expect(statements.length).toBeGreaterThan(1);
    for (const statement of statements) expect(bytes(statement)).toBeLessThanOrEqual(500);
  });

  it("round-trips every row through D1, quotes, emoji and blobs included", async () => {
    const rows = [
      [1, "it's 'quoted'", 2.25, new Uint8Array([1, 2, 3])],
      [2, "café ☕️ 🎶", null, null],
    ];

    await run(insertStatements("notes", columns, rows, { maxBytes: 200 }));

    const { results } = await env.DB.prepare("SELECT id, body, score, hex(data) AS data FROM notes ORDER BY id").all();
    expect(results).toEqual([
      { id: 1, body: "it's 'quoted'", score: 2.25, data: "010203" },
      { id: 2, body: "café ☕️ 🎶", score: null, data: "" },
    ]);
  });

  it("appends a value too long for one statement in chunks that each fit", async () => {
    const body = "line with a ' quote and é\n".repeat(400);
    const statements = insertStatements("notes", columns, [[7, body, null, null]], { maxBytes: 1000 });

    for (const statement of statements) expect(bytes(statement)).toBeLessThanOrEqual(1000);
    await run(statements);

    const row = await env.DB.prepare("SELECT body FROM notes WHERE id = 7").first<{ body: string }>();
    expect(row?.body).toBe(body);
  });
});

describe("sequenceStatements", () => {
  const nextId = async () => {
    await env.DB.prepare("INSERT INTO counted (body) VALUES ('new')").run();
    return (await env.DB.prepare("SELECT max(id) AS id FROM counted").first<{ id: number }>())?.id;
  };

  beforeEach(async () => {
    await env.DB.prepare("DROP TABLE IF EXISTS counted").run();
    await env.DB.prepare("CREATE TABLE counted (id integer PRIMARY KEY AUTOINCREMENT, body text)").run();
    await env.DB.prepare("INSERT INTO counted (id, body) VALUES (5, 'loaded')").run();
  });

  it("makes a new row's id continue from the snapshot's counter, not the highest id", async () => {
    await run(sequenceStatements([{ name: "counted", seq: 12 }]));
    expect(await nextId()).toBe(13);
  });
});
