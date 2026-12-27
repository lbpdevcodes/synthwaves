// Uploads every finished video in a folder to your library, one at a time, the way bin/import_video
// uploads one: each is converted here first when it needs it, and its subtitles go up after it.
//
// - Titles come from the file names (Dazed.and.Confused.1993.1080p.mkv is "Dazed and Confused"). Fix any
//   in FOLDER/synthwaves-titles.txt, one "Theres Something About Mary = There's Something About Mary" a line.
// - Every video filed is written to FOLDER/synthwaves-uploaded.log, and a title in that log is never
//   uploaded again, so a rerun is safe.
// - A video still downloading (a .part file, or a file still being written) and a release's sample clip
//   are skipped.
// - Subtitles are the files beside a video, or else the text tracks inside it.
// - A file name that numbers an episode (Show.S01E02.mkv, Show.2x05.mkv) goes up as that episode.
import { resolve } from "node:path";
import { SynthwavesApi, type Account } from "../lib/api.ts";
import { Connection } from "../lib/connection.ts";
import { ScriptError } from "../lib/errors.ts";
import { libraryAt } from "../lib/library.ts";
import { Uploads } from "../lib/uploads.ts";
import { EmbeddedSubtitles } from "./embedded-subtitles.ts";
import { Encoder } from "./encoder.ts";
import { FolderImport, type Uploading } from "./folder-import.ts";
import { UploadLog } from "./folder-notes.ts";
import { keepAwake } from "./keep-awake.ts";
import { accountFor, choiceOption, isFolder, readOptions, runScript } from "./script.ts";
import { SubtitleUpload } from "./subtitle-upload.ts";
import { VideoImporter, type VideoFields } from "./video-importer.ts";
import { VideoTools } from "./video-tools.ts";

const USAGE = `Usage: bin/import_videos FOLDER [options]
    --dry-run      Say what it would upload and skip, and upload nothing
    --type TYPE    File every video as a movie or as tv. Default: tv for an episode, else movie
    --genre NAME   File every video under this genre (repeatable)
    --animated     File every video as animated
    --host URL     Your library's address. Default: ENV[SYNTHWAVES_HOST]

Set SYNTHWAVES_CLIENT_ID and SYNTHWAVES_SECRET_KEY to an API key (make one on your library's /settings page).
`;

const OPTIONS = {
  "dry-run": { type: "boolean" },
  type: { type: "string" },
  genre: { type: "string", multiple: true },
  animated: { type: "boolean" },
  host: { type: "string" },
} as const;

async function main(argv: string[], signal: AbortSignal): Promise<number> {
  const { values, positionals } = readOptions(argv, OPTIONS);
  const video_type = choiceOption("type", values.type, ["movie", "tv"]);
  if (!positionals[0]) {
    process.stderr.write(USAGE);
    return 1;
  }
  const folder = resolve(positionals[0]);
  if (!isFolder(folder)) throw new ScriptError(`no such folder: ${folder}`);
  const host = libraryAt(values.host);

  const tools = new VideoTools({ signal });
  const folderImport = new FolderImport(
    folder,
    process.stdout,
    new EmbeddedSubtitles(tools),
    new UploadLog(folder, host),
  );
  if (values["dry-run"]) {
    await folderImport.plan();
    return 0;
  }
  const account = accountFor(host);
  keepAwake();
  const fields = { video_type, genres: values.genre, animated: values.animated };
  return (await folderImport.upload(uploading(account, tools, fields, signal))) ? 0 : 1;
}

function uploading(account: Account, tools: VideoTools, fields: VideoFields, signal: AbortSignal): Uploading {
  const out = process.stdout;
  const api = new SynthwavesApi(new Connection(signal), account);
  const importer = new VideoImporter(api, new Uploads(api, out), new Encoder(tools, out));
  return { importer, subtitles: new SubtitleUpload(api, out), fields };
}

await runScript({ name: "import_videos", usage: USAGE, main });
