import { describe, expect, it } from "vitest";
import { letterOf, lettersIn, startOfLetter } from "../../web/src/letters";

describe("letterOf", () => {
  it("is the first letter, whatever its case or accent", () => {
    expect(["abba", "Élan", "Zedd"].map(letterOf)).toEqual(["A", "E", "Z"]);
  });

  it("is # for a number, a sign or another alphabet", () => {
    expect(["2Pac", "+44", "Кино", ""].map(letterOf)).toEqual(["#", "#", "#", "#"]);
  });
});

describe("startOfLetter", () => {
  const names = ["+44", "ABBA", "Air", "Björk", "Zedd", "Émilie"];

  it("finds the first name under a letter", () => {
    expect(startOfLetter(names, "A")).toBe(1);
    expect(startOfLetter(names, "B")).toBe(3);
  });

  it("answers -1 for a letter no name starts with", () => {
    expect(startOfLetter(names, "Q")).toBe(-1);
  });

  it("knows which letters have names, to offer only those", () => {
    expect([...lettersIn(names)]).toEqual(["#", "A", "B", "Z", "E"]);
  });
});
