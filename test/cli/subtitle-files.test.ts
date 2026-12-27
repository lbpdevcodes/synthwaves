import { basename } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { subtitlesBeside } from "../../scripts/import/subtitle-files.ts";
import { place, scratch } from "./support/files.ts";

describe("subtitlesBeside", () => {
  let folder: string;
  let movie: string;
  const found = async () => (await subtitlesBeside(movie)).map((path) => path.slice(folder.length + 1));

  beforeEach(() => {
    folder = `${scratch()}/The Odyssey (2026) [1080p] [BluRay]`;
    movie = place(folder, "The.Odyssey.2026.mp4");
  });

  it("finds the files in a Subs folder beside the video", async () => {
    place(folder, "Subs/English.srt", "english");
    place(folder, "Subs/Canadian.fre.srt", "french");

    expect(await found()).toEqual(["Subs/Canadian.fre.srt", "Subs/English.srt"]);
  });

  it("finds nothing beside a video that came without any", async () => {
    place(folder, "Poster.jpg");

    expect(await found()).toEqual([]);
  });

  it("finds the files beside the video that are named after it, and no others", async () => {
    place(folder, "The.Odyssey.2026.en.srt", "english");
    place(folder, "the.odyssey.2026.fr.VTT", "french");
    place(folder, "Another.Movie.srt", "someone else's");

    expect(await found()).toEqual(["The.Odyssey.2026.en.srt", "the.odyssey.2026.fr.VTT"]);
  });

  it("leaves another episode whose name only starts like this one's", async () => {
    const episode = place(folder, "Show.S01E1.mkv");
    place(folder, "Show.S01E1.en.srt", "episode 1");
    place(folder, "Show.S01E10.en.srt", "episode 10");

    expect((await subtitlesBeside(episode)).map((path) => basename(path))).toEqual(["Show.S01E1.en.srt"]);
  });

  it("keeps one of two files with the same bytes, under its Subs name", async () => {
    place(folder, "Subs/English.srt", "the same english");
    place(folder, "The.Odyssey.2026.srt", "the same english");

    expect(await found()).toEqual(["Subs/English.srt"]);
  });

  it("finds the files in the video's own folder inside Subs", async () => {
    place(folder, "Subs/The.Odyssey.2026/2_English.srt", "english");
    place(folder, "Subs/Another.Episode/2_English.srt", "another episode's english");

    expect(await found()).toEqual(["Subs/The.Odyssey.2026/2_English.srt"]);
  });
});
