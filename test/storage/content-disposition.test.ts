import { describe, expect, it } from "vitest";
import { contentDisposition } from "../../src/storage/content-disposition";

// Expected headers are what Rails 8.1 gave for ActionDispatch::Http::ContentDisposition.format(
// disposition: "attachment", filename: ActiveStorage::Filename.new(name).sanitized).
describe("contentDisposition", () => {
  it("writes the header Active Storage signs into a download URL", () => {
    const cases: [string, string][] = [
      ["song.mp3", "attachment; filename=\"song.mp3\"; filename*=UTF-8''song.mp3"],
      [
        "Caf\u00e9 del Mar.flac",
        "attachment; filename=\"Cafe del Mar.flac\"; filename*=UTF-8''Caf%C3%A9%20del%20Mar.flac",
      ],
      [
        "Bj\u00f6rk \u2013 J\u00f3ga.m4a",
        "attachment; filename=\"Bjork %3F Joga.m4a\"; filename*=UTF-8''Bj%C3%B6rk%20%E2%80%93%20J%C3%B3ga.m4a",
      ],
      ['a"b;c:d.mp3', "attachment; filename=\"a-b-c-d.mp3\"; filename*=UTF-8''a-b-c-d.mp3"],
      ["  spaced .mp3 ", "attachment; filename=\"spaced .mp3\"; filename*=UTF-8''spaced%20.mp3"],
      ["50% off $5|x.mp3", "attachment; filename=\"50- off -5-x.mp3\"; filename*=UTF-8''50-%20off%20-5-x.mp3"],
      [
        "\u65e5\u672c\u8a9e.mp3",
        "attachment; filename=\"%3F%3F%3F.mp3\"; filename*=UTF-8''%E6%97%A5%E6%9C%AC%E8%AA%9E.mp3",
      ],
      ["emoji \ud83c\udfb5.mp3", "attachment; filename=\"emoji %3F.mp3\"; filename*=UTF-8''emoji%20%F0%9F%8E%B5.mp3"],
      ["\ufb01ne.mp3", "attachment; filename=\"%3Fne.mp3\"; filename*=UTF-8''%EF%AC%81ne.mp3"],
      [
        "Stra\u00dfe \u1e9e.ogg",
        "attachment; filename=\"Strasse SS.ogg\"; filename*=UTF-8''Stra%C3%9Fe%20%E1%BA%9E.ogg",
      ],
      ["tab\there.mp3", "attachment; filename=\"tab-here.mp3\"; filename*=UTF-8''tab-here.mp3"],
      [
        "back\\slash/fwd<>?*.mp3",
        "attachment; filename=\"back-slash-fwd----.mp3\"; filename*=UTF-8''back-slash-fwd----.mp3",
      ],
      ["\u202eevil.mp3", "attachment; filename=\"-evil.mp3\"; filename*=UTF-8''-evil.mp3"],
      [
        "\u0152uvre \u00deorn \u0141\u00f3d\u017a.wav",
        "attachment; filename=\"OEuvre Thorn Lodz.wav\"; filename*=UTF-8''%C5%92uvre%20%C3%9Eorn%20%C5%81%C3%B3d%C5%BA.wav",
      ],
      [
        "a+b&c=d#e~f`g^h!.mp3",
        "attachment; filename=\"a+b%26c%3Dd#e~f`g^h!.mp3\"; filename*=UTF-8''a+b&c%3Dd#e~f`g^h!.mp3",
      ],
    ];
    expect(cases.map(([name]) => contentDisposition("attachment", name))).toEqual(cases.map(([, header]) => header));
  });
});
