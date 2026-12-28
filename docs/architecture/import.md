# Importing

## The import API

**Import API** (`src/import/`, mounted at `/api/import`): what `bin/import_*`
and the push rake tasks send. Tracks, playlists, direct uploads, uploads in
parts (`src/storage/multipart.ts`), videos and subtitles. Attaching a direct
upload reads its first 4 KB to name its type (`src/storage/identify.ts`,
`Blob#identify`), in REST's track create too; a file storage never received
answers 503. A video goes in `processing` unless the CLI sent its details and
thumbnail and `VideoConversionStrategy` would keep it as it is
(`src/videos/`). Otherwise `synthwaves process` converts it on the Mac.
Every conversion writes 8-bit H.264, and a 10-bit H.264 file (`pixel_format`
in its details) is converted too: an Apple TV plays its sound with no picture.

## The import commands

**Import commands** (`bin/import_*`, `scripts/import/`): run on the Mac by
Node, with an API key (`SYNTHWAVES_CLIENT_ID`, `SYNTHWAVES_SECRET_KEY`,
`--host`). Ports of the Rails repo's scripts, with the same flags.

- `import_video` and `import_videos` convert here first, with the settings
  `npm run process` uses (`scripts/lib/video.ts`). `import_videos` keeps
  `synthwaves-uploaded.log` and `synthwaves-titles.txt` in the folder.
  `import_video` shares the log, beside the video: it skips a file already
  sent to that server (same name and size) unless `--again` is given.
- `import_audio` fetches YouTube tracks' audio with `yt-dlp`.
- `import_music` is Rails' `rake library:push`. It keeps the local files
  unless `--delete` is given, where Rails always deleted them. Its
  `synthwaves-uploaded-music.log` names each song sent by its file's MD5, so
  a rerun sends none twice. `--delete` asks the server first.
- `scripts/lib/` is what they share with `npm run process`: the API client,
  uploads (in parts over 100 MB), ffmpeg arguments and tags.
- Ctrl-C aborts one signal, which every request and command takes. Clean up
  in `finally` or `catch`, and catch only `ScriptError` to carry on.
