// Downloads the audio of tracks imported from YouTube with this computer's yt-dlp (YouTube turns servers
// away), pushes each file to your library, and deletes its own copy.
import { readdir, readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { SynthwavesApi } from "../lib/api.ts";
import { execute, lastLine } from "../lib/command.ts";
import { Connection } from "../lib/connection.ts";
import { ScriptError } from "../lib/errors.ts";
import { libraryAt } from "../lib/library.ts";
import { accountFor, integerOption, readOptions, runScript } from "./script.ts";
import { inTemporaryFolder } from "./temporary.ts";

const USAGE = `Usage: bin/import_audio PLAYLIST_URL [options]
       bin/import_audio --album ID [options]
    --album ID             Push audio for an existing album
    --limit N              Push at most N tracks
    --category C           Import category (default: music)
    --playlist ID          Add imported tracks to an existing playlist
    --new-playlist NAME    Add imported tracks to a new playlist
    --host URL             Your library's address. Default: ENV[SYNTHWAVES_HOST]
    --client-id ID         Default: ENV[SYNTHWAVES_CLIENT_ID]
    --secret-key KEY       Default: ENV[SYNTHWAVES_SECRET_KEY]
`;

const OPTIONS = {
  album: { type: "string" },
  limit: { type: "string" },
  category: { type: "string", default: "music" },
  playlist: { type: "string" },
  "new-playlist": { type: "string" },
  host: { type: "string" },
  "client-id": { type: "string" },
  "secret-key": { type: "string" },
} as const;

interface Track {
  id: number;
  title: string;
  youtube_video_id: string | null;
  has_audio?: boolean;
}

interface Imported {
  title: string;
  track_count: number;
  tracks_missing_audio: number;
  missing_audio: Track[];
}

interface PlaylistImport {
  url: string;
  category: string;
  playlist_id?: number;
  new_playlist_name?: string;
}

async function main(argv: string[], signal: AbortSignal): Promise<number> {
  const { values, positionals } = readOptions(argv, OPTIONS);
  const album = integerOption("album", values.album);
  const limit = integerOption("limit", values.limit);
  const playlist_id = integerOption("playlist", values.playlist);
  const url = positionals[0];
  if (!url && album === undefined) throw new ScriptError("pass a playlist URL or --album ID");
  const host = libraryAt(values.host);
  const account = accountFor(host, { clientId: values["client-id"], secretKey: values["secret-key"] });
  await ytDlp(["--version"], signal);

  const api = new SynthwavesApi(new Connection(signal), account);
  const missing =
    album === undefined
      ? await importPlaylist(api, {
          url: url!,
          category: values.category,
          playlist_id,
          new_playlist_name: values["new-playlist"],
        })
      : await albumTracksMissingAudio(api, album);
  return pushAll(api, missing.slice(0, limit), signal);
}

// A music import files tracks under several artists' albums, so the reply itself lists those missing audio.
async function importPlaylist(api: SynthwavesApi, body: PlaylistImport): Promise<Track[]> {
  const imported = await api.post<Imported>("api/v1/youtube_imports", { failure: "import failed", body });
  const { title, track_count, tracks_missing_audio, missing_audio } = imported;
  process.stdout.write(`Imported "${title}" — ${track_count} tracks, ${tracks_missing_audio} missing audio\n`);
  return missing_audio;
}

async function albumTracksMissingAudio(api: SynthwavesApi, id: number): Promise<Track[]> {
  const request = { failure: `could not fetch album ${id}` };
  const { tracks } = await api.get<{ tracks: Track[] }>(`api/v1/albums/${id}`, request);
  return tracks.filter((track) => !track.has_audio && track.youtube_video_id);
}

async function pushAll(api: SynthwavesApi, tracks: Track[], signal: AbortSignal): Promise<number> {
  const out = process.stdout;
  if (tracks.length === 0) {
    out.write("Nothing to do — all tracks have audio.\n");
    return 0;
  }
  out.write(`Pushing audio for ${tracks.length} track${tracks.length === 1 ? "" : "s"}...\n`);
  const failed = [];
  for (const track of tracks) {
    out.write(`  ${track.title}... `);
    const problem = await problemPushing(api, track, signal);
    out.write(`${problem ?? "ok"}\n`);
    if (problem) failed.push(track.title);
  }
  out.write(`Done: ${tracks.length - failed.length} pushed, ${failed.length} failed\n`);
  if (failed.length) out.write(`Failed tracks: ${failed.join(", ")}\n`);
  return failed.length ? 1 : 0;
}

// Downloads one track's audio and pushes it, and answers what went wrong, if anything did.
async function problemPushing(api: SynthwavesApi, track: Track, signal: AbortSignal): Promise<string | null> {
  return inTemporaryFolder(async (folder) => {
    let step = "DOWNLOAD";
    try {
      const file = await download(track.youtube_video_id!, folder, signal);
      step = "PUSH";
      await push(api, track.id, file);
      return null;
    } catch (error) {
      if (!(error instanceof ScriptError)) throw error;
      return `${step} FAILED (${error.message})`;
    }
  });
}

async function download(videoId: string, folder: string, signal: AbortSignal): Promise<string> {
  const best = ["-x", "--audio-format", "mp3", "--audio-quality", "0", "--no-playlist"];
  const url = `https://www.youtube.com/watch?v=${videoId}`;
  const { code, stdout, stderr } = await ytDlp([...best, "-o", join(folder, "%(id)s.%(ext)s"), url], signal);
  const mp3 = (await readdir(folder)).find((name) => name.endsWith(".mp3"));
  if (code === 0 && mp3) return join(folder, mp3);
  const errors = `${stdout}\n${stderr}`.split("\n").filter((line) => /ERROR|error/.test(line));
  throw new ScriptError(errors.length ? lastLine(errors.join("\n")) : `yt-dlp made no MP3 (exit ${code})`);
}

async function push(api: SynthwavesApi, trackId: number, path: string): Promise<void> {
  const raw = formWith("audio_file", basename(path), await readFile(path));
  const request = { failure: "audio rejected", raw };
  const { has_audio } = await api.post<{ has_audio: boolean }>(`api/v1/tracks/${trackId}/audio`, request);
  if (!has_audio) throw new ScriptError("the server took the file, but the track still has no audio");
}

// A multipart/form-data body of one file. The name is yt-dlp's (<video id>.mp3), so it needs no escaping.
function formWith(field: string, filename: string, contents: Buffer) {
  const boundary = `----importaudio${Math.random().toString(36).slice(2)}`;
  const disposition = `Content-Disposition: form-data; name="${field}"; filename="${filename}"`;
  const head = `--${boundary}\r\n${disposition}\r\nContent-Type: application/octet-stream\r\n\r\n`;
  const bytes = Buffer.concat([Buffer.from(head), contents, Buffer.from(`\r\n--${boundary}--\r\n`)]);
  return { type: `multipart/form-data; boundary=${boundary}`, bytes };
}

async function ytDlp(args: string[], signal: AbortSignal) {
  try {
    return await execute("yt-dlp", args, { signal });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    throw new ScriptError("yt-dlp is not installed (brew install yt-dlp)", { cause: error });
  }
}

await runScript({ name: "import_audio", usage: USAGE, main });
