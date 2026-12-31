# Add music and videos

For a few songs, upload them in the [desktop app](connect-your-apps.md). For whole folders, or any video, use the import commands below.

## Get the commands ready

1. Install [Node 26](https://nodejs.org) and [ffmpeg](https://ffmpeg.org).
2. Get the code, if you don't have it already:

   ```bash
   git clone https://github.com/lbpdevcodes/synthwaves.git
   cd synthwaves
   npm ci
   ```

3. Open `/settings` on your library's address and make an API key. Copy the secret key straight away, because it isn't shown again.
4. In the terminal, say which library is yours and give it the key:

   ```bash
   export SYNTHWAVES_HOST=https://music.example.com
   export SYNTHWAVES_CLIENT_ID=your-client-id
   export SYNTHWAVES_SECRET_KEY=your-secret-key
   ```

   These last until you close the terminal.

An API key can change your whole library, so keep it private. You can revoke it on the same page.

## A folder of music

```bash
bin/import_music ~/Music/Albums --dry-run   # lists what it would upload
bin/import_music ~/Music/Albums
```

- It takes MP3, M4A, FLAC, OGG, Opus, AAC, WAV, WMA and WebM files.
- Titles, artists, albums and covers come from the tags inside each file.
- It remembers what it sent, so you can stop it and run it again.
- Your own files stay where they are. `--delete` removes each one once your library has it.

Then run [`npm run process`](#finish-the-slower-work).

## A folder of videos

```bash
bin/import_videos ~/Movies --dry-run
bin/import_videos ~/Movies
```

- Videos that won't play everywhere are converted on your computer first, which can take a while.
- Titles come from the file names. To correct any, add a file called `synthwaves-titles.txt` to the folder, with a line such as `Theres Something About Mary = There's Something About Mary`.
- Subtitles come from `.srt` and `.vtt` files beside the video, or else from text subtitles inside it.
- You can run it again safely. It skips what it has already sent.

## One video, or a series

```bash
bin/import_video "Dazed.and.Confused.1993.mkv" --genre Comedy
```

To keep a show's episodes together, name the show with `--folder`, and number each episode:

```bash
bin/import_video "My.Show.S01E01.mkv" --folder "My Show" --season 1 --episode 1
```

This sends a whole season, if its files sort in order and none is missing:

```bash
episode=1
for file in ~/Shows/My.Show.S01*.mkv; do
  bin/import_video "$file" --folder "My Show" --season 1 --episode "$episode"
  episode=$((episode + 1))
done
```

`import_videos` reads numbers such as `S01E02` from the file names by itself, but doesn't group episodes into a show.

## Audio from a YouTube playlist

This needs [yt-dlp](https://github.com/yt-dlp/yt-dlp). Only import what you have the right to copy.

```bash
bin/import_audio "https://www.youtube.com/playlist?list=..." --new-playlist "Road trip"
```

## Finish the slower work

```bash
npm run process
```

This does the work that a Cloudflare Worker can't. It evens out loudness between songs, converts formats that browsers can't play, and reads the tags of songs uploaded without them. It uses the same settings as the import commands, stops when nothing is left, and is safe to run at any time. Run it after adding music.

Song details from MusicBrainz arrive by themselves, a few songs every five minutes.

Every command lists its options with `--help`, except `npm run process`, which only takes `--host`.
