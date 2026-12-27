import { describe, expect, it } from "vitest";
import { episodeIn, isSampleClip, titleFrom } from "../../scripts/import/file-names.ts";

describe("titleFrom", () => {
  it.each([
    ["Dazed.and.Confused.1993.1080p.BluRay.x264-GalaxyRG.mkv", "Dazed and Confused", "dots, up to the release year"],
    ["Kung Fu Hustle 2004 1080p x264.mkv", "Kung Fu Hustle", "spaces"],
    ["Half_Baked_1998_1080p.mkv", "Half Baked", "underscores"],
    ["Kung Fu Hustle (2004) [1080p].mkv", "Kung Fu Hustle", "a year in brackets"],
    ["happy.gilmore.1996.1080p.mkv", "Happy Gilmore", "words capitalized"],
    ["The.Legend.Of.Ron.Burgundy.2004.mp4", "The Legend of Ron Burgundy", "short words lowercase after the first"],
    ["Theres.Something.About.Mary.EXTENDED.CUT.1998.1080p.mp4", "Theres Something About Mary", "no edition words"],
    ["Blade.Runner.2049.2017.1080p.mkv", "Blade Runner 2049", "a year in the title"],
    ["1917.2019.1080p.mkv", "1917", "a year that is the title"],
    ["Clip.1080p.WEB-DL.x264.mkv", "Clip", "a quality tag and no year"],
    ["home movie.mp4", "Home Movie", "neither year nor tag"],
    ["1080p.mkv", "1080p", "nothing but a tag"],
  ])("reads %s as %s (%s)", (filename, title) => {
    expect(titleFrom(filename)).toBe(title);
  });
});

describe("episodeIn", () => {
  it.each([
    ["The.Wire.S01E02.720p.HDTV.mkv", 1, 2],
    ["law.and.order.svu.s01.e07.dvdrip.mp4", 1, 7],
    ["South Park S03 E11.mp4", 3, 11],
    ["south_park_s03_e11.mp4", 3, 11],
    ["The.Office.2x05.Halloween.mkv", 2, 5],
  ])("reads the season and episode in %s", (filename, season_number, episode_number) => {
    expect(episodeIn(filename)).toEqual({ season_number, episode_number });
  });

  it.each(["Heat.1995.1920x1080.x264.mkv", "Heat.1995.DVDRip.16x9.XviD.avi", "Heat.1995.4x3.avi", "12.Angry.Men.mkv"])(
    "reads none in %s",
    (filename) => {
      expect(episodeIn(filename)).toEqual({});
    },
  );
});

describe("isSampleClip", () => {
  it.each([
    ["heat.1995.1080p.bluray-grp.sample.mkv", true],
    ["Heat-GRP-Sample.avi", true],
    ["Sample.People.2000.1080p.mkv", false],
  ])("%s: %s", (filename, sample) => {
    expect(isSampleClip(filename)).toBe(sample);
  });
});
