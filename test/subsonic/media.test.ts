import { beforeEach, describe, expect, it } from "vitest";
import {
  attach,
  createAlbum,
  createArtist,
  createFolder,
  createTrack,
  createUser,
  createVideo,
  resetLibrary,
} from "../support/library";
import { createListener, subsonicJson, subsonicResponse } from "../support/subsonic";

let listener: number;

beforeEach(async () => {
  await resetLibrary();
  listener = await createListener();
});

// The object a redirect points at, under the bucket's prefix.
async function redirectedTo(method: string, params: Record<string, string>) {
  const response = await subsonicResponse(method, params);
  const location = response.headers.get("location");
  return { status: response.status, key: location && new URL(location).pathname.replace("/media/files/", "") };
}

// Rails' head :not_found: a 404 with an empty body, unlike a method Subsonic doesn't have.
async function bareNotFound(method: string, params: Record<string, string>) {
  const response = await subsonicResponse(method, params);
  return { status: response.status, body: await response.text() };
}

async function album() {
  const artist = await createArtist(listener, "Burial");
  return { artist, album: await createAlbum(listener, artist, "Untrue") };
}

describe("Subsonic stream and download", () => {
  it("redirect to the track's audio in the bucket", async () => {
    const { artist, album: untrue } = await album();
    const track = await createTrack(listener, untrue, artist, "Archangel");
    await attach("Track", track, "audio_file", {
      key: "audio-key",
      filename: "Archangel.mp3",
      content_type: "audio/mpeg",
    });

    expect(await redirectedTo("stream", { id: String(track) })).toEqual({ status: 302, key: "audio-key" });
    expect(await redirectedTo("download", { id: String(track) })).toEqual({ status: 302, key: "audio-key" });
  });

  it("answer error 70 for a track with no audio, another user's track, or an unknown id", async () => {
    const { artist, album: untrue } = await album();
    const silent = await createTrack(listener, untrue, artist, "Silent");
    const stranger = await createUser("stranger@example.com", "secret");
    const theirs = await createTrack(stranger, untrue, artist, "Theirs");
    await attach("Track", theirs, "audio_file", { key: "their-audio", filename: "x.mp3", content_type: "audio/mpeg" });

    for (const id of [String(silent), String(theirs), "999999", "abc"])
      expect((await subsonicJson("stream", { id })).error).toEqual({ code: 70, message: "Song not found" });
  });
});

describe("Subsonic getCoverArt", () => {
  it("redirects to the album's cover, reading the id's number before the dash, whatever size is asked", async () => {
    const { album: untrue } = await album();
    await attach("Album", untrue, "cover_image", {
      key: "cover-key",
      filename: "cover.jpg",
      content_type: "image/jpeg",
    });

    expect(await redirectedTo("getCoverArt", { id: `${untrue}-1733000000`, size: "300" })).toEqual({
      status: 302,
      key: "cover-key",
    });
  });

  it("answers a bare 404 for an album with no cover or an unknown one", async () => {
    const { album: untrue } = await album();

    for (const id of [String(untrue), "999999"])
      expect(await bareNotFound("getCoverArt", { id })).toEqual({ status: 404, body: "" });
  });
});

describe("Subsonic videoStream", () => {
  it("redirects to a ready video's file, and answers error 70 for one still converting", async () => {
    const ready = await createVideo(listener, "Heat");
    const converting = await createVideo(listener, "Ronin", { status: "processing" });
    for (const video of [ready, converting])
      await attach("Video", video, "file", { key: `file-${video}`, filename: "v.mp4", content_type: "video/mp4" });

    expect(await redirectedTo("videoStream", { id: String(ready) })).toEqual({ status: 302, key: `file-${ready}` });
    expect((await subsonicJson("videoStream", { id: String(converting) })).error).toEqual({
      code: 70,
      message: "Video not found",
    });
  });
});

describe("Subsonic getVideoThumbnail", () => {
  it("redirects to the thumbnail at its own size, and answers a bare 404 when there is none", async () => {
    const heat = await createVideo(listener, "Heat");
    const bare = await createVideo(listener, "Ronin");
    await attach("Video", heat, "thumbnail", { key: "thumb-key", filename: "t.jpg", content_type: "image/jpeg" });

    expect(await redirectedTo("getVideoThumbnail", { id: String(heat), size: "300" })).toEqual({
      status: 302,
      key: "thumb-key",
    });
    expect(await bareNotFound("getVideoThumbnail", { id: String(bare) })).toEqual({ status: 404, body: "" });
  });
});

describe("Subsonic getFolderCover", () => {
  it("redirects to the folder's own cover first", async () => {
    const folder = await createFolder(listener, "Batman");
    await attach("Folder", folder, "cover_image", {
      key: "folder-cover",
      filename: "c.jpg",
      content_type: "image/jpeg",
    });
    const episode = await createVideo(listener, "E1", { folder_id: folder });
    await attach("Video", episode, "thumbnail", {
      key: "episode-thumb",
      filename: "t.jpg",
      content_type: "image/jpeg",
    });

    expect(await redirectedTo("getFolderCover", { id: String(folder) })).toEqual({ status: 302, key: "folder-cover" });
  });

  it("falls back to the first ready episode with a thumbnail, by season and episode", async () => {
    const folder = await createFolder(listener, "South Park");
    const later = await createVideo(listener, "S1E2", { folder_id: folder, season_number: 1, episode_number: 2 });
    const first = await createVideo(listener, "S1E1", { folder_id: folder, season_number: 1, episode_number: 1 });
    const converting = await createVideo(listener, "S0E1", {
      folder_id: folder,
      season_number: 0,
      episode_number: 1,
      status: "processing",
    });
    for (const video of [later, first, converting])
      await attach("Video", video, "thumbnail", {
        key: `thumb-${video}`,
        filename: "t.jpg",
        content_type: "image/jpeg",
      });

    expect(await redirectedTo("getFolderCover", { id: String(folder) })).toEqual({
      status: 302,
      key: `thumb-${first}`,
    });
  });

  it("falls back to the first subfolder with a cover, by name, at any depth", async () => {
    const show = await createFolder(listener, "South Park");
    await createFolder(listener, "Season 1", { parent_id: show });
    const season2 = await createFolder(listener, "Season 2", { parent_id: show });
    const extras = await createFolder(listener, "Extras", { parent_id: season2 });
    await attach("Folder", extras, "cover_image", {
      key: "extras-cover",
      filename: "c.jpg",
      content_type: "image/jpeg",
    });
    const late = await createFolder(listener, "Season 3", { parent_id: show });
    await attach("Folder", late, "cover_image", { key: "late-cover", filename: "c.jpg", content_type: "image/jpeg" });

    expect(await redirectedTo("getFolderCover", { id: String(show) })).toEqual({ status: 302, key: "extras-cover" });
  });

  it("answers a bare 404 when nothing in the folder has a picture, or for an unknown folder", async () => {
    const folder = await createFolder(listener, "Empty");

    for (const id of [String(folder), "999999"])
      expect(await bareNotFound("getFolderCover", { id })).toEqual({ status: 404, body: "" });
  });
});
