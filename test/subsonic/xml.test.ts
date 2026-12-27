import { describe, expect, it } from "vitest";
import { RubyFloat } from "../../src/lib/ruby";
import { toXmlDocument } from "../../src/subsonic/xml";

const body = (xml: string) => xml.replace('<?xml version="1.0" encoding="UTF-8"?>', "");

describe("toXmlDocument, as Builder::XmlMarkup writes it", () => {
  it("escapes quotes, newlines and carriage returns in attributes", () => {
    const xml = toXmlDocument("artist", { name: 'Say "Hi"\nthen\rgo & <run>' });

    expect(body(xml)).toBe('<artist name="Say &quot;Hi&quot;&#10;then&#13;go &amp; &lt;run&gt;"></artist>');
  });

  it("replaces characters XML forbids with U+FFFD, in attributes and text, and keeps tabs and non-ASCII", () => {
    const xml = toXmlDocument("song", { title: "a\u0001b\u000bc\ufffed\tÉ", lyrics: ["x\u0000y"] });

    expect(body(xml)).toBe('<song title="a\ufffdb\ufffdc\ufffdd\tÉ"><lyrics>x\ufffdy</lyrics></song>');
  });
});

describe("XML floats", () => {
  it("writes a Float column's value as Ruby does, in an attribute", () => {
    const xml = toXmlDocument("r", { playbackPosition: { id: "7", position: new RubyFloat(1289) } });

    expect(xml).toBe(
      '<?xml version="1.0" encoding="UTF-8"?><r><playbackPosition id="7" position="1289.0"></playbackPosition></r>',
    );
  });
});
