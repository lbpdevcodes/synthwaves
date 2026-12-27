import { describe, expect, it } from "vitest";
import { normalizeEmailAddress } from "../../src/db/schema";

// User `normalizes :email_address, with: ->(e) { e.strip.downcase }`, under Ruby 4.0.
describe("normalizeEmailAddress", () => {
  it("strips ASCII whitespace and downcases", () => {
    expect(normalizeEmailAddress(" Me@Example.COM\n")).toBe("me@example.com");
  });

  it("keeps a no-break space and writes no final sigma, as Ruby does", () => {
    expect(normalizeEmailAddress("\u00a0ΣΑΣ@example.com")).toBe("\u00a0σασ@example.com");
  });
});
