import { describe, expect, it } from "vitest";
import { decode64 } from "../../src/lib/ruby";

// What Ruby's String#unpack1("m") (Base64.decode64) gives for each, from Ruby itself: characters outside
// the alphabet are skipped, "=" ends the text, and a short last group gives what it has.
const RUBY: [string, number[]][] = [
  ["", []],
  ["aGVsbG8=", [104, 101, 108, 108, 111]],
  ["aGVsbG8", [104, 101, 108, 108, 111]],
  ["aGVsbA", [104, 101, 108, 108]],
  ["aGVsbA==", [104, 101, 108, 108]],
  ["aGVs\nbG8=", [104, 101, 108, 108, 111]],
  ["aGV sbG8=", [104, 101, 108, 108, 111]],
  ["a", []],
  ["ab", [105]],
  ["abc", [105, 183]],
  ["abcd", [105, 183, 29]],
  ["ab=cd", [105]],
  ["a=bcd", [105, 183, 29]],
  ["abc=d", [105, 183]],
  ["=abc", [105, 183]],
  ["ab==cd==", [105]],
  ["!!aGVs*bG8", [104, 101, 108, 108, 111]],
  ["aGVsbG8=aGVsbG8=", [104, 101, 108, 108, 111]],
  ["SGVsbG8gV29ybGQh", [72, 101, 108, 108, 111, 32, 87, 111, 114, 108, 100, 33]],
  ["/+8A", [255, 239, 0]],
  ["-_8A", [240]],
  ["Zm9v YmFy\r\n", [102, 111, 111, 98, 97, 114]],
  ["Zg=", [102]],
  ["Zm=9v", [102]],
  ["Z===", []],
  ["Zm9vYg", [102, 111, 111, 98]],
  ["Zm9vYmE", [102, 111, 111, 98, 97]],
  ["QUJD\u0000REVG", [65, 66, 67, 68, 69, 70]],
];

describe("decode64", () => {
  it.each(RUBY)("reads %j as Ruby does", (text, bytes) => {
    expect([...decode64(text)]).toEqual(bytes);
  });
});
