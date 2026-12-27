import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { libraryAt } from "../../scripts/lib/library.ts";
import { run } from "./support/run.ts";

let folder: string;
beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), "library-"));
  writeFileSync(join(folder, "Heat.mkv"), "a film");
});
afterAll(() => rmSync(folder, { recursive: true }));

describe("the library a command works with", () => {
  it("is the one --host names, before the one in the environment", () => {
    expect(libraryAt("https://music.example.com", "https://other.example.com")).toBe("https://music.example.com");
    expect(libraryAt(undefined, "https://other.example.com")).toBe("https://other.example.com");
  });

  it("can be typed as people type an address", () => {
    expect(libraryAt("music.example.com")).toBe("https://music.example.com");
    expect(libraryAt("https://music.example.com/settings")).toBe("https://music.example.com");
    expect(libraryAt("http://localhost:8787/")).toBe("http://localhost:8787");
  });

  // The key would cross the network for anyone to read.
  it("is reached over HTTPS, unless it is this computer", () => {
    expect(() => libraryAt("http://music.example.com")).toThrow("https");
  });

  it.each(["https://", "ftp://music.example.com", "not an address"])("is never %s", (given) => {
    expect(() => libraryAt(given)).toThrow(given);
  });

  it.each([
    ["bin/import_music", () => [folder]],
    ["bin/import_music", () => [folder, "--dry-run"]],
    ["bin/import_video", () => [join(folder, "Heat.mkv")]],
    ["bin/import_videos", () => [folder]],
    ["bin/import_audio", () => ["--album", "1"]],
    ["scripts/process/main.ts", () => []],
  ])("has to be named: %s sends nothing without one", async (script, args) => {
    const env = { SYNTHWAVES_CLIENT_ID: "bc_id", SYNTHWAVES_SECRET_KEY: "secret", SYNTHWAVES_HOST: "" };

    const { err, code } = await run(script, args(), { env });

    expect(err).toContain("--host");
    expect(err).toContain("SYNTHWAVES_HOST");
    expect(code).not.toBe(0);
  });
});
