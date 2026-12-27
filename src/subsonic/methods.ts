import type { User } from "../db/schema";
import { getAlbum } from "./albums";
import { getArtist } from "./artists";
import { getArtists, getIndexes } from "./browsing";
import { ok } from "./envelope";
import { getAlbumList2, getRandomSongs } from "./lists";
import { getFolder, getFolders } from "./folders";
import { createFolder, deleteFolder, updateFolder } from "./folder-writes";
import { getPlaylist, getPlaylists } from "./playlists";
import { getInternetRadioStations } from "./radio";
import { getCoverArt, getFolderCover, getVideoThumbnail, stream, videoStream } from "./media";
import { getSearch3 } from "./search";
import { getStarred2 } from "./starred";
import { getPlaybackPosition, getVideo, getVideoSubtitle, getVideos, savePlaybackPosition } from "./videos";
import { createPlaylist, deletePlaylist, shufflePlaylist } from "./playlist-writes";
import { scrobble, star, unstar } from "./interaction";
import { getSong } from "./songs";
import type { SubsonicParams } from "./params";
import type { XmlHash } from "./xml";

// What every Subsonic method receives: the database, the signed-in user and the request's parameters.
export interface Request {
  db: D1Database;
  env: Env;
  origin: string; // the address the request came to
  user: User;
  params: SubsonicParams;
}

// A method answers with the envelope's contents, or with a whole response (a WebVTT file).
export type Method = (request: Request) => XmlHash | Response | Promise<XmlHash | Response>;

// A Map, so a name every object has (constructor, toString) is no method.
export const METHODS = new Map<string, Method>([
  ["ping", () => ok()],
  ["getLicense", ({ user }) => ok({ license: { valid: true, email: user.emailAddress } })],
  ["getMusicFolders", () => ok({ musicFolders: { musicFolder: [{ id: 1, name: "Music" }] } })],
  ["getIndexes", getIndexes],
  ["getArtists", getArtists],
  ["getSong", getSong],
  ["getAlbum", getAlbum],
  ["getArtist", getArtist],
  ["getAlbumList2", getAlbumList2],
  ["getRandomSongs", getRandomSongs],
  ["search3", getSearch3],
  ["getPlaylists", getPlaylists],
  ["getPlaylist", getPlaylist],
  ["getStarred2", getStarred2],
  ["getVideos", getVideos],
  ["getVideo", getVideo],
  ["getVideoSubtitle", getVideoSubtitle],
  ["getPlaybackPosition", getPlaybackPosition],
  ["savePlaybackPosition", savePlaybackPosition],
  ["createPlaylist", createPlaylist],
  ["deletePlaylist", deletePlaylist],
  ["shufflePlaylist", shufflePlaylist],
  ["star", star],
  ["unstar", unstar],
  ["scrobble", scrobble],
  ["getFolders", getFolders],
  ["getFolder", getFolder],
  ["createFolder", createFolder],
  ["updateFolder", updateFolder],
  ["deleteFolder", deleteFolder],
  ["getInternetRadioStations", getInternetRadioStations],
  ["stream", stream],
  ["download", stream],
  ["getCoverArt", getCoverArt],
  ["videoStream", videoStream],
  ["getVideoThumbnail", getVideoThumbnail],
  ["getFolderCover", getFolderCover],
]);
