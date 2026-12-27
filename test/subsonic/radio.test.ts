import { beforeEach, describe, expect, it } from "vitest";
import { createExternalStream, resetLibrary } from "../support/library";
import { createListener, subsonicJson } from "../support/subsonic";

let listener: number;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
});

describe("Subsonic getInternetRadioStations", () => {
  it("lists the user's radio streams, not their YouTube ones, with an empty home page when none is known", async () => {
    const lofi = await createExternalStream(listener, "Lofi", {
      source_type: "stream",
      stream_url: "https://radio.example/lofi",
      original_url: "https://radio.example/lofi.pls",
    });
    const jazz = await createExternalStream(listener, "Jazz", {
      source_type: "stream",
      stream_url: "https://radio.example/jazz",
    });
    await createExternalStream(listener, "A Live Set", {
      source_type: "youtube",
      youtube_url: "https://youtube.example/x",
    });

    const body = await subsonicJson("getInternetRadioStations");

    expect((body.internetRadioStations as { internetRadioStation: unknown[] }).internetRadioStation).toEqual([
      {
        id: `stream-${lofi}`,
        name: "Lofi",
        streamUrl: "https://radio.example/lofi",
        homePageUrl: "https://radio.example/lofi.pls",
      },
      { id: `stream-${jazz}`, name: "Jazz", streamUrl: "https://radio.example/jazz", homePageUrl: "" },
    ]);
  });
});
