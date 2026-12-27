import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { attachAudio, createAlbum, createArtist, createTrack, createUser, resetLibrary } from "../support/library";
import { asked, cookieFrom, createVisitor, open, ORIGIN, SHELL, signedIn, signIn } from "../support/web";

let listener: number;

beforeEach(async () => {
  await resetLibrary();
  listener = await createVisitor();
  asked.length = 0;
});

describe("the app's pages", () => {
  it("serves the app to a signed-in visitor at /", async () => {
    const response = await open("/", await signedIn());

    expect(response.status).toBe(200);
    expect(await response.text()).toBe(SHELL);
    expect(asked).toEqual(["/app/"]);
  });

  it("serves the app for a playlist's page, so a reload stays on it", async () => {
    const response = await open("/playlists/12", await signedIn());

    expect(response.status).toBe(200);
    expect(await response.text()).toBe(SHELL);
  });

  it.each([
    "/now-playing",
    "/playlists",
    "/playlists/favorites",
    "/artists",
    "/artists/12",
    "/albums",
    "/albums/12",
    "/search",
    "/videos",
    "/videos/12",
    "/shows/12",
  ])("serves the app at %s, and returns a sign-in there", async (page) => {
    expect((await open(page, await signedIn())).status).toBe(200);
    expect((await signIn(`return_to=${encodeURIComponent(page)}`)).headers.get("location")).toBe(page);
  });

  it("sends a signed-out visitor to sign in, and back to the page after", async () => {
    const away = await open("/playlists/12");

    expect(away.status).toBe(302);
    expect(away.headers.get("location")).toBe("/session/new");
    expect(asked).toEqual([]);

    const back = await signIn(cookieFrom(away, "return_to"));

    expect(back.status).toBe(303);
    expect(back.headers.get("location")).toBe("/playlists/12");
  });

  it("lands a sign-in with nowhere to return on the profile, as the iOS Profile tab expects", async () => {
    const response = await signIn();

    expect(response.headers.get("location")).toBe("/profile");
  });

  it("returns a sign-in only to the app's own pages, never to another site", async () => {
    for (const elsewhere of [
      "//evil.example/",
      "https://evil.example/",
      "/\\evil.example",
      "/\t/evil.example",
      "/profile",
    ]) {
      const response = await signIn(`return_to=${encodeURIComponent(elsewhere)}`);

      expect(response.headers.get("location")).toBe("/profile");
    }
  });
});

describe("GET /web/tracks/:id/audio", () => {
  it("redirects to the track's audio in storage, signed", async () => {
    const artist = await createArtist(listener, "Burial");
    const track = await createTrack(listener, await createAlbum(listener, artist, "Untrue"), artist, "Archangel");
    await attachAudio(track, "archangel-key");

    const response = await open(`/web/tracks/${track}/audio`, await signedIn());

    expect(response.status).toBe(302);
    const location = new URL(response.headers.get("location")!);
    expect(location.pathname).toBe(`/${env.STORAGE_PREFIX}/archangel-key`);
    expect(location.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
  });

  it("answers 404 for a track with no audio, or someone else's", async () => {
    const artist = await createArtist(listener, "Burial");
    const silent = await createTrack(listener, await createAlbum(listener, artist, "Untrue"), artist, "Archangel");
    const someone = await createUser("someone@example.com", "x");
    const theirArtist = await createArtist(someone, "Burial");
    const theirs = await createTrack(
      someone,
      await createAlbum(someone, theirArtist, "Untrue"),
      theirArtist,
      "Archangel",
    );
    await attachAudio(theirs);
    const cookie = await signedIn();

    expect((await open(`/web/tracks/${silent}/audio`, cookie)).status).toBe(404);
    expect((await open(`/web/tracks/${theirs}/audio`, cookie)).status).toBe(404);
  });
});

describe("POST /web/plays", () => {
  const play = async (trackId: number, cookie: string) =>
    open("/web/plays", cookie, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ track_id: trackId }),
    });

  it("records a play of the visitor's track", async () => {
    const artist = await createArtist(listener, "Burial");
    const track = await createTrack(listener, await createAlbum(listener, artist, "Untrue"), artist, "Archangel");

    const response = await play(track, await signedIn());

    expect(response.status).toBe(200);
    expect((await env.DB.prepare(`SELECT user_id, track_id FROM play_histories`).all()).results).toEqual([
      { user_id: listener, track_id: track },
    ]);
  });

  it("answers 404 for someone else's track, recording nothing", async () => {
    const someone = await createUser("someone@example.com", "x");
    const artist = await createArtist(someone, "Burial");
    const theirs = await createTrack(someone, await createAlbum(someone, artist, "Untrue"), artist, "Archangel");

    const response = await play(theirs, await signedIn());

    expect(response.status).toBe(404);
    expect(await env.DB.prepare(`SELECT count(*) AS n FROM play_histories`).first("n")).toBe(0);
  });
});
