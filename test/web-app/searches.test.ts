import { describe, expect, it } from "vitest";
import { remember } from "../../web/src/searches";

describe("remember", () => {
  it("keeps the latest search first, once, whatever its case", () => {
    expect(remember(["prince", "burial"], " Burial ")).toEqual(["Burial", "prince"]);
  });

  it("keeps eight", () => {
    const nine = Array.from({ length: 9 }, (_, index) => `search ${index}`);

    expect(nine.reduce(remember, [] as string[])).toEqual(nine.toReversed().slice(0, 8));
  });

  it("ignores a blank search", () => {
    expect(remember(["prince"], "  ")).toEqual(["prince"]);
  });
});
