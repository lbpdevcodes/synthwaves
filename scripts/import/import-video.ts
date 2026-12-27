// Uploads one local video file (a movie, or an episode of a series) to your library. The file streams
// from disk, in parts when it is large, and stays where it is.
//
// Whatever would need converting is converted here first, into a temporary MP4 with the Mac worker's own
// settings: the whole video when it isn't H.264, only the sound when it is surround or not AAC, and only
// the container when H.264 and stereo AAC come in something other than MP4. That needs ffmpeg (brew
// install ffmpeg); --no-encode skips it and leaves the conversion to `npm run process`.
//
// Subtitle files that came with the video go up after it: .srt and .vtt files in a Subs folder beside it
// (or Subs/<video name>/), and those beside it named after it (Heat.en.srt).
//
// Each video filed is written to synthwaves-uploaded.log beside it, the log bin/import_videos keeps, and a
// file in that log isn't sent again without --again.
import { basename, dirname, resolve } from "node:path";
import { SynthwavesApi } from "../lib/api.ts";
import { Connection } from "../lib/connection.ts";
import { ScriptError } from "../lib/errors.ts";
import { libraryAt } from "../lib/library.ts";
import { Uploads } from "../lib/uploads.ts";
import { Encoder, PassThrough } from "./encoder.ts";
import { titleFrom } from "./file-names.ts";
import { TitleFixes, UPLOAD_LOG, UploadLog } from "./folder-notes.ts";
import { accountFor, choiceOption, integerOption, isFile, readOptions, runScript } from "./script.ts";
import { subtitlesBeside } from "./subtitle-files.ts";
import { SubtitleUpload } from "./subtitle-upload.ts";
import { VideoImporter, type VideoFields } from "./video-importer.ts";
import { VideoTools } from "./video-tools.ts";

const USAGE = `Usage: bin/import_video PATH [options]
    --title TITLE      Default: the file name
    --folder NAME      File it in a folder (a series), created if missing
    --season N         Season number
    --episode N        Episode number
    --type TYPE        movie or tv. Default: tv with --episode, else movie
    --year N           Release year. Default: the one in the file name
    --genre NAME       File it under this genre (repeatable)
    --animated         File it as animated (Shrek is animated, and a comedy)
    --no-encode        Upload as-is; the server converts it
    --subtitle PATH    Send this subtitle file (repeatable); default: the ones found beside the video
    --no-subtitles     Send no subtitle files
    --again            Upload it even if synthwaves-uploaded.log says it is up already
    --host URL         Your library's address. Default: ENV[SYNTHWAVES_HOST]

Set SYNTHWAVES_CLIENT_ID and SYNTHWAVES_SECRET_KEY to an API key (make one on your library's /settings page).
`;

const OPTIONS = {
  title: { type: "string" },
  folder: { type: "string" },
  season: { type: "string" },
  episode: { type: "string" },
  type: { type: "string" },
  year: { type: "string" },
  genre: { type: "string", multiple: true },
  animated: { type: "boolean" },
  "no-encode": { type: "boolean" },
  subtitle: { type: "string", multiple: true },
  "no-subtitles": { type: "boolean" },
  again: { type: "boolean" },
  host: { type: "string" },
} as const;

type Values = ReturnType<typeof readOptions<typeof OPTIONS>>["values"];

async function main(argv: string[], signal: AbortSignal): Promise<number> {
  const { values, positionals } = readOptions(argv, OPTIONS);
  const fields = fieldsFrom(values);
  if (!positionals[0]) {
    process.stderr.write(USAGE);
    return 1;
  }
  const host = libraryAt(values.host);
  const account = accountFor(host);

  const movie = resolve(positionals[0]);
  if (!isFile(movie)) throw new ScriptError(`no such file: ${movie}`);
  const out = process.stdout;
  const log = new UploadLog(dirname(movie), host);
  const already = values.again ? null : log.filedAs(movie);
  if (already !== null) {
    out.write(`Skipping ${basename(movie)}: uploaded already as video ${already}. Pass --again to upload it again.\n`);
    return 0;
  }
  // The title bin/import_videos would look for. A titles file it can't read stops this before the upload.
  const title = new TitleFixes(dirname(movie)).apply(titleFrom(movie));
  const subtitles = await subtitlesFor(movie, values);
  out.write(`Subtitles: ${subtitles.map((path) => basename(path)).join(", ") || "none"}\n`);

  const api = new SynthwavesApi(new Connection(signal), account);
  const preparer = values["no-encode"] ? new PassThrough() : new Encoder(new VideoTools({ signal }), out);
  const filed = await new VideoImporter(api, new Uploads(api, out), preparer).call(movie, fields);
  // Before the subtitles go, so a refused one can't lead to the video being sent twice.
  const problem = problemRecording(() => log.record(movie, title, filed.id));
  const page = `${host}/videos/${filed.id}`;
  out.write(`Filed "${filed.title}" as video ${filed.id} (${filed.status}).\n`);
  out.write(
    filed.status === "ready"
      ? `It is ready to watch: ${page}\n`
      : `It appears under Watch → Videos once the server has processed it: ${page}\n`,
  );
  if (problem) out.write(`Could not write ${UPLOAD_LOG} (${problem}), so running this again would upload it again.\n`);

  const failures = await new SubtitleUpload(api, out).call(filed.id, subtitles);
  if (failures.length === 0) return 0;
  failures.forEach((failure) => console.error(`import_video: could not add ${failure}`));
  throw new ScriptError(`video ${filed.id} is uploaded; add the missing subtitles at ${page}/edit`);
}

// The video is up by now, so a folder that can't be written to is no reason to fail.
function problemRecording(record: () => void): string | null {
  try {
    record();
    return null;
  } catch (error) {
    return (error as Error).message;
  }
}

const fieldsFrom = (values: Values): VideoFields => ({
  title: values.title,
  folder_name: values.folder,
  season_number: integerOption("season", values.season),
  episode_number: integerOption("episode", values.episode),
  video_type: choiceOption("type", values.type, ["movie", "tv"]),
  year: integerOption("year", values.year),
  genres: values.genre,
  animated: values.animated,
});

async function subtitlesFor(movie: string, values: Values): Promise<string[]> {
  if (values["no-subtitles"]) return [];
  if (!values.subtitle) return subtitlesBeside(movie);
  const named = values.subtitle.map((path) => resolve(path));
  const missing = named.find((path) => !isFile(path));
  if (missing) throw new ScriptError(`no such subtitle file: ${missing}`);
  return named;
}

await runScript({ name: "import_video", usage: USAGE, main });
