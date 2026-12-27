// Uploads the music files in a folder to your library, each filed as a track with its own tags and cover.
// A track the server has already, with audio, is left as it is there. The files stay on this computer
// unless --delete says otherwise.
//
// Each song sent is written to FOLDER/synthwaves-uploaded-music.log, and one in that log is never sent
// again, so a rerun is safe. Delete a song's line to send it again.
import { homedir } from "node:os";
import { join, resolve, sep } from "node:path";
import { SynthwavesApi } from "../lib/api.ts";
import { Connection } from "../lib/connection.ts";
import { ScriptError } from "../lib/errors.ts";
import { libraryAt } from "../lib/library.ts";
import { Uploads } from "../lib/uploads.ts";
import { filesUnder, sortedByPath } from "./folder-scan.ts";
import { keepAwake } from "./keep-awake.ts";
import { MusicFolder } from "./music-folder.ts";
import { isMusic, MusicImporter } from "./music-importer.ts";
import { MusicLog } from "./music-log.ts";
import { accountFor, isFolder, readOptions, runScript } from "./script.ts";

const USAGE = `Usage: bin/import_music FOLDER [options]
    --dry-run         List what it would upload, and upload nothing
    --exclude PATH    Leave out this folder (repeatable). Default: ~/Music/Music, the Music app's library,
                      unless FOLDER is inside it
    --delete          Delete each file from this computer once the server has it, and the folders that empties
    --host URL        Your library's address. Default: ENV[SYNTHWAVES_HOST]

Set SYNTHWAVES_CLIENT_ID and SYNTHWAVES_SECRET_KEY to an API key (make one on your library's /settings page).
`;

const OPTIONS = {
  "dry-run": { type: "boolean" },
  exclude: { type: "string", multiple: true },
  delete: { type: "boolean" },
  host: { type: "string" },
} as const;

async function main(argv: string[], signal: AbortSignal): Promise<number> {
  const { values, positionals } = readOptions(argv, OPTIONS);
  if (!positionals[0]) {
    process.stderr.write(USAGE);
    return 1;
  }
  const folder = resolve(positionals[0]);
  if (!isFolder(folder)) throw new ScriptError(`no such folder: ${folder}`);
  const host = libraryAt(values.host);
  const account = values["dry-run"] ? null : accountFor(host);
  const files = await musicUnder(folder, values.exclude);
  const music = new MusicFolder(folder, files, new MusicLog(folder, host), process.stdout);
  if (!account) {
    await music.plan();
    return 0;
  }
  keepAwake();
  const api = new SynthwavesApi(new Connection(signal), account);
  const importer = new MusicImporter(api, new Uploads(api, process.stdout));
  return (await music.upload(importer, { deleting: values.delete ?? false })) ? 0 : 1;
}

async function musicUnder(folder: string, exclude?: string[]): Promise<string[]> {
  const library = join(homedir(), "Music/Music");
  const excluded = exclude?.map((path) => resolve(path)) ?? (isWithin(library, folder) ? [] : [library]);
  const files = await filesUnder(folder, (locked, reason) =>
    process.stdout.write(`Skipping the folder ${locked}: it can't be read (${reason})\n`),
  );
  return sortedByPath(files.filter((path) => isMusic(path) && !excluded.some((outer) => isWithin(outer, path))));
}

const isWithin = (outer: string, path: string) => path === outer || path.startsWith(outer + sep);

await runScript({ name: "import_music", usage: USAGE, main });
