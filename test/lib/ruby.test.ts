import { describe, expect, it } from "vitest";
import { RubyFloat, blank, downcase, integerForWhere, presence, splitStripped, strip, toF } from "../../src/lib/ruby";

// Expected texts are what Ruby 3.4 printed for each Float#to_s.
describe("RubyFloat", () => {
  it("prints as Ruby's Float#to_s", () => {
    const cases: [number, string][] = [
      [1289, "1289.0"],
      [0, "0.0"],
      [0.5, "0.5"],
      [1234.567, "1234.567"],
      [100, "100.0"],
      [1e14, "100000000000000.0"],
      [123456789012345.6, "123456789012345.6"],
      [1e15, "1.0e+15"],
      [1234567890123456, "1.234567890123456e+15"],
      [123456789012345680, "1.2345678901234568e+17"],
      [0.0001, "0.0001"],
      [0.00099, "0.00099"],
      [1e-5, "1.0e-05"],
      [2.5e-7, "2.5e-07"],
      [1 / 3, "0.3333333333333333"],
      [-2.5, "-2.5"],
    ];
    expect(cases.map(([value]) => String(new RubyFloat(value)))).toEqual(cases.map(([, text]) => text));
  });
});

// Expected values are what ActiveModel::Type::Integer#serialize gave, which is how a WHERE binds a param.
describe("integerForWhere", () => {
  it("reads a number as to_i does, and anything that doesn't start like one as nil", () => {
    const cases: [string, number | null][] = [
      ["3abc", 3],
      [" 3", 3],
      ["+5", 5],
      ["-2", -2],
      ["3.9", 3],
      ["1_000", 1000],
      ["0x1A", 0],
      ["abc", null],
      ["", null],
      ["  ", null],
      [" 3", null],
    ];
    expect(cases.map(([text]) => integerForWhere(text))).toEqual(cases.map(([, value]) => value));
  });
});

// String#blank? matches /\A[[:space:]]*\z/: Unicode's White_Space, which has NEL (U+0085) and not
// the byte order mark (U+FEFF) that JavaScript's \s and trim() take as space.
describe("blank", () => {
  it("is true for empty and Unicode whitespace, NEL included", () => {
    expect(["", " ", "\t\n", "\u0085", "\u3000 \u00a0"].map(blank)).toEqual([true, true, true, true, true]);
  });

  it("is false for any other character, the byte order mark included", () => {
    expect(["a", " x ", "\ufeff", "\u200b"].map(blank)).toEqual([false, false, false, false]);
  });

  it("gives presence its answer", () => {
    expect([presence("\u0085"), presence("\ufeff")]).toEqual([null, "\ufeff"]);
  });
});

// Ruby 4.0's String#strip and #downcase, as the Rails app's Ruby printed them.
describe("strip", () => {
  it("removes ASCII whitespace and NULs from both ends", () => {
    expect(strip("\0 \t a b \n\0")).toBe("a b");
  });

  it("keeps any other space, such as a no-break space or NEL", () => {
    expect([strip("\u00a0a\u00a0"), strip("\u0085a")]).toEqual(["\u00a0a\u00a0", "\u0085a"]);
  });

  it("is how splitStripped strips each field", () => {
    expect(splitStripped("\0a, b", ",")).toEqual(["a", "b"]);
  });
});

describe("downcase", () => {
  it("maps each character on its own, with no final sigma", () => {
    expect([downcase("ΣΑΣ"), downcase("DubStep")]).toEqual(["σασ", "dubstep"]);
  });

  it("maps a character to more than one where Unicode does", () => {
    expect(downcase("İ")).toBe("i\u0307");
  });
});

// String#to_f, as the Rails app's Ruby printed each.
describe("toF", () => {
  it("reads the number a string starts with, and 0.0 when it starts with none", () => {
    expect(["12abc", "  +3.5e2", "1.5e", "1.", ".5", "-.5", "abc", "0x10", "\u00a01"].map(toF)).toEqual([
      12, 350, 1.5, 1, 0.5, -0.5, 0, 0, 0,
    ]);
  });

  it("takes single underscores between digits", () => {
    expect(["1_000.2_5", "1__0", "1_.5", "1e1_0"].map(toF)).toEqual([1000.25, 1, 1, 1e10]);
  });

  it("overflows to Infinity and underflows to 0.0", () => {
    expect([toF("1e400"), toF("1e-400")]).toEqual([Infinity, 0]);
  });
});
