import { describe, expect, it } from "vitest";
import { contentType } from "../../src/storage/marcel";

// Each answer is what Marcel 1.1.0 gave in Ruby for the same bytes, name and declared type.
const bytes = (text: string, padding = 20) =>
  new Uint8Array([...text].map((ch) => ch.charCodeAt(0)).concat(new Array(padding).fill(0)));
const SAMPLES = {
  id3: bytes("ID3\x03\x00\x00\x00\x00\x00\x00"),
  frames: bytes("\xFF\xFB\x90\x00"),
  flac: bytes('fLaC\x00\x00\x00"'),
  wav: bytes("RIFF\x24\x00\x00\x00WAVEfmt "),
  vorbis: bytes(`OggS\x00\x02${"\x00".repeat(22)}\x01vorbis`),
  opus: bytes(`OggS\x00\x02${"\x00".repeat(22)}OpusHead`),
  m4a: bytes("\x00\x00\x00\x20ftypM4A \x00\x00\x02\x00M4A isommp42"),
  dash: bytes("\x00\x00\x00\x18ftypdash\x00\x00\x00\x00iso6mp41"),
  isom: bytes("\x00\x00\x00\x20ftypisom\x00\x00\x02\x00isomiso2mp41"),
  webm: bytes("\x1A\x45\xDF\xA3\x9F\x42\x86\x81\x01\x42\xF7\x81\x01\x42\xF2\x81\x04\x42\xF3\x81\x08\x42\x82\x84webm"),
  adts: bytes("\xFF\xF1\x50\x80"),
  garbage: bytes("not audio at all", 0),
  png: bytes("\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR\x01\x02\x03", 0),
};

describe("contentType", () => {
  it.each([
    ["id3", "audio/mpeg"],
    ["frames", "audio/mpeg"],
    ["flac", "audio/flac"],
    ["wav", "audio/x-wav"],
    ["vorbis", "audio/ogg"],
    ["opus", "audio/opus"],
    ["m4a", "audio/mp4"],
    ["dash", "video/quicktime"],
    ["isom", "video/mp4"],
    ["webm", "application/x-matroska"],
    ["adts", "application/octet-stream"],
    ["garbage", "application/octet-stream"],
    ["png", "image/png"],
  ] as const)("names %s by its bytes alone as %s", (sample, type) => {
    expect(contentType({ bytes: SAMPLES[sample] })).toBe(type);
  });

  it.each([
    ["x.mp3", "audio/mpeg"],
    ["X.MP3", "audio/mpeg"],
    ["a.b.flac", "audio/flac"],
    ["x.m4a", "audio/mp4"],
    ["x.wav", "audio/x-wav"],
    ["x.webm", "video/webm"],
    ["x.xyz", "chemical/x-xyz"],
    ["x.weba", "application/octet-stream"],
    ["noext", "application/octet-stream"],
    ["..mp3", "application/octet-stream"],
    [".mp3", "application/octet-stream"],
    ["x.mp3.", "application/octet-stream"],
    ["x.mp3 ", "application/octet-stream"],
    ["dir/x.mp3", "audio/mpeg"],
  ])("names %s by its name as %s", (name, type) => {
    expect(contentType({ name })).toBe(type);
  });

  it("keeps the bytes' type over a name or declared type that is no child of it", () => {
    expect(contentType({ bytes: SAMPLES.id3, name: "x.flac" })).toBe("audio/mpeg");
    expect(contentType({ bytes: SAMPLES.png, name: "x.png", declared: "image/apng" })).toBe("image/png");
    expect(contentType({ bytes: SAMPLES.dash, name: "x.mp3" })).toBe("video/quicktime");
  });

  it("moves to a later candidate that is a child of the current one", () => {
    expect(contentType({ bytes: SAMPLES.dash, name: "x.m4a" })).toBe("audio/mp4");
    expect(contentType({ bytes: SAMPLES.webm, name: "x.webm", declared: "audio/webm" })).toBe("video/webm");
    expect(contentType({ bytes: SAMPLES.m4a, name: "x.m4a", declared: "audio/x-m4a" })).toBe("audio/mp4");
  });

  it("takes a declared type, lower-cased and without parameters, before the name, unless it is binary or no type", () => {
    expect(contentType({ bytes: SAMPLES.garbage, name: "x.mp3", declared: "audio/mp3" })).toBe("audio/mp3");
    expect(contentType({ bytes: SAMPLES.garbage, name: "x.flac", declared: "Audio/X-Thing; q=1" })).toBe(
      "audio/x-thing",
    );
    expect(contentType({ bytes: SAMPLES.garbage, name: "x.flac", declared: "application/octet-stream" })).toBe(
      "audio/flac",
    );
    expect(contentType({ bytes: SAMPLES.garbage, name: "x.flac", declared: "nonsense" })).toBe("audio/flac");
  });
});
