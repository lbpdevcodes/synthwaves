import { describe, expect, it } from "vitest";
import { paramsFromJson, paramsFromQuery } from "../../src/rest/rails-params";

// Expected values are what Rails 8.1 built for each input (ActionDispatch::ParamBuilder and
// Request::Utils.normalize_encode_params).
describe("paramsFromQuery", () => {
  it("nests keys as Rails does: a[b] is a hash, a[] a list, a[][b] a list of hashes", () => {
    expect(paramsFromQuery("a[]&b[]=&c&d=1&e[x]=1&e[y][]=2&f[][g]=1&f[][h]=2&f[][g]=3")).toEqual({
      a: [],
      b: [""],
      c: null,
      d: "1",
      e: { x: "1", y: ["2"] },
      f: [{ g: "1", h: "2" }, { g: "3" }],
    });
  });

  it("decodes plus signs and percent escapes, and keeps the last of a repeated key", () => {
    expect(paramsFromQuery("name=Night+Bus%21&x=1&& x=2&a=b=c")).toEqual({ name: "Night Bus!", x: "2", a: "b=c" });
  });

  it("refuses a key used as both a list and a hash, a bad escape, or bytes that aren't UTF-8", () => {
    for (const query of ["a[]=1&a[b]=2", "a=%zz", "a=%ff"])
      expect(() => paramsFromQuery(query), query).toThrow(expect.objectContaining({ status: 400 }));
  });

  it("never writes through a key named __proto__", () => {
    const params = paramsFromQuery("__proto__[polluted]=1");

    expect([({} as Record<string, unknown>).polluted, params.__proto__]).toEqual([undefined, { polluted: "1" }]);
  });
});

describe("paramsFromJson", () => {
  it("drops nulls from lists at any depth, and keeps them elsewhere", () => {
    expect(paramsFromJson({ a: [null, 1, [null, 2]], b: { c: [null] }, d: null })).toEqual({
      a: [1, [2]],
      b: { c: [] },
      d: null,
    });
  });

  it("puts a body that isn't an object under _json", () => {
    expect([paramsFromJson([null, 5]), paramsFromJson("x")]).toEqual([{ _json: [5] }, { _json: "x" }]);
  });
});
