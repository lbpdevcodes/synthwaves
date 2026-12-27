import { basename } from "node:path";
import { parseFile } from "music-metadata";
import { downcase, extname } from "../../src/lib/ruby.ts";
import type { SynthwavesApi } from "../lib/api.ts";
import { Refusal, ScriptError } from "../lib/errors.ts";
import { localFile, type LocalFile } from "../lib/local-file.ts";
import { tagsOf, type Tags } from "../lib/tags.ts";
import type { Uploads } from "../lib/uploads.ts";

const CONTENT_TYPES: Record<string, string> = {
  mp3: "audio/mpeg",
  flac: "audio/flac",
  ogg: "audio/ogg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  wav: "audio/wav",
  wma: "audio/x-ms-wma",
  opus: "audio/opus",
  webm: "audio/webm",
};

export interface FiledTrack {
  id: number;
  title: string;
  artist: string;
  // False when the server had the track, with audio, already.
  created: boolean;
}

const formatOf = (path: string) => downcase(extname(basename(path))).slice(1);

export const isMusic = (path: string): boolean => Object.hasOwn(CONTENT_TYPES, formatOf(path));

export const musicFile = (path: string): Promise<LocalFile> =>
  localFile(path, basename(path), CONTENT_TYPES[formatOf(path)]!);

// Uploads a music file to storage, then files it as a track with the tags read from it here.
export class MusicImporter {
  readonly #api: SynthwavesApi;
  readonly #uploads: Uploads;

  constructor(api: SynthwavesApi, uploads: Uploads) {
    this.#api = api;
    this.#uploads = uploads;
  }

  async call(file: LocalFile): Promise<FiledTrack> {
    const { cover_art, ...tags } = await tagsIn(file.path);
    const cover = cover_art && {
      cover_art: Buffer.from(cover_art.data).toString("base64"),
      cover_art_mime_type: cover_art.mime_type,
    };
    const body = {
      signed_blob_id: await this.#uploads.store(file),
      ...tags,
      ...cover,
      file_format: formatOf(file.path),
    };
    return this.#api.post<FiledTrack>("api/import/tracks", { failure: "track import rejected", body });
  }

  // Whether the server still has the track, with its audio.
  async hasAudio(trackId: number): Promise<boolean> {
    try {
      const request = { failure: `could not check track ${trackId}` };
      return (await this.#api.get<{ has_audio: boolean }>(`api/v1/tracks/${trackId}`, request)).has_audio;
    } catch (error) {
      if (error instanceof Refusal && error.status === 404) return false;
      throw error;
    }
  }
}

async function tagsIn(path: string): Promise<Tags> {
  try {
    const read = await parseFile(path, { duration: true });
    // The reader takes any bytes named .mp3, and finds nothing in them.
    if (!read.format.sampleRate && !read.format.duration) throw new Error("no audio in it");
    return tagsOf(read);
  } catch (error) {
    throw new ScriptError(`could not read its tags: ${(error as Error).message}`, { cause: error });
  }
}
