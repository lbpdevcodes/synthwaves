import { describe, expect, it } from "vitest";
import { bindControls, describeTrack, showPlayback } from "../../web/src/player/media-session";

type Handler = ((details: { seekTime?: number }) => void) | null;

class FakeSession {
  metadata: unknown = null;
  playbackState = "none";
  handlers = new Map<string, Handler>();
  positions: unknown[] = [];
  setActionHandler(action: string, handler: Handler) {
    this.handlers.set(action, handler);
  }
  setPositionState(state: unknown) {
    this.positions.push(state);
  }
}

const TRACK = {
  id: 1,
  title: "Archangel",
  artist: "Burial",
  artist_id: 7,
  album: "Untrue",
  album_id: 9,
  cover_id: null,
  duration: 238,
  gain_db: null,
};

describe("describeTrack", () => {
  it("shows the track's title, artist and album", () => {
    const session = new FakeSession();

    describeTrack(session, TRACK, (init) => ({ made: init }));

    expect(session.metadata).toEqual({ made: { title: "Archangel", artist: "Burial", album: "Untrue" } });
  });
});

describe("bindControls", () => {
  it("answers play, pause, previous, next and seek from the lock screen or the car", () => {
    const session = new FakeSession();
    const calls: unknown[] = [];
    bindControls(session, {
      resume: () => calls.push("resume"),
      pause: () => calls.push("pause"),
      previous: () => calls.push("previous"),
      next: () => calls.push("next"),
      seek: (seconds) => calls.push(["seek", seconds]),
    });

    for (const action of ["play", "pause", "previoustrack", "nexttrack"]) session.handlers.get(action)!({});
    session.handlers.get("seekto")!({ seekTime: 42.5 });

    expect(calls).toEqual(["resume", "pause", "previous", "next", ["seek", 42.5]]);
  });
});

describe("showPlayback", () => {
  it("says whether it plays, and where it is in the track", () => {
    const session = new FakeSession();

    showPlayback(session, true, 61.2, 238);

    expect(session.playbackState).toBe("playing");
    expect(session.positions).toEqual([{ duration: 238, position: 61.2, playbackRate: 1 }]);
  });

  it("gives no position before the track's length is known, which the browser would refuse", () => {
    const session = new FakeSession();

    showPlayback(session, false, 0, Number.NaN);

    expect(session.playbackState).toBe("paused");
    expect(session.positions).toEqual([]);
  });

  it("never puts the position past the end, which the browser would refuse", () => {
    const session = new FakeSession();

    showPlayback(session, true, 238.4, 238);

    expect(session.positions).toEqual([{ duration: 238, position: 238, playbackRate: 1 }]);
  });
});
