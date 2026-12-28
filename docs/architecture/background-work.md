# Background work

**Background work** has no Solid Queue. Rails' jobs become rows in
`pending_work`, a table of the Worker's own (`src/work/queue.ts`):

- **Queued** by the write that would enqueue the job, in its batch. A new
  track (`newTrackWork`) queues `tags` unless the tags came with it. It also
  queues `convert_audio` for webm, ogg, wav, aac or wma, else `loudness`,
  and always `musicbrainz`. Attaching audio to a track queues
  `audio_details`, and a video filed `processing` queues `convert_video`.
- **The Mac's kinds:** `synthwaves process` (`npm run process`,
  `scripts/process/`) does every kind but `musicbrainz` and `apple_music`.
  - It signs in with an API key (`SYNTHWAVES_CLIENT_ID`,
    `SYNTHWAVES_SECRET_KEY`, `--host`), then lists the work
    (`GET /api/import/work`), oldest first. Each item comes with an
    hour-long signed URL for its file.
  - It takes one item per listing, so a long conversion never leaves the
    next URL expired. It downloads the file, runs the Rails job's own
    ffmpeg and ffprobe arguments, uploads what it made, and reports
    (`POST /api/import/work/:id`). Unlike Rails, a converted video is
    always 8-bit (`import.md`).
  - Tags come from music-metadata, mapped to `MetadataExtractor`'s fields
    (`tags.ts`); a FLAC's bitrate is WahWah's figure.
  - A failure goes back as `/failure`, which counts the try. After three,
    the item is no longer listed; a failed `convert_video` marks the video
    `failed`.
  - It exits 1 when anything failed, and does nothing when nothing waits.
- **Results** (`src/work/results.ts`, `video-results.ts`) apply what the
  jobs would have saved: tags through the artist and album resolver (the
  uploader's own fields win), a converted file in place of the old, whose
  blob waits for the purge sweep; loudness; and a video's details and
  thumbnail.
- **Enrichment runs** are triggered manually with `POST /api/import/enrichment/run` and the dedicated
  `ENRICHMENT_TRIGGER_SECRET` bearer token. The endpoint is operator-only and IP-rate-limited; it does
  not accept an ordinary user API key. Uploads only enqueue work and never call MusicBrainz or Apple Music.
  It runs both kinds side by side in `waitUntil`, which Cloudflare cancels 30 s after the answer, so it
  takes no new track after 20 s. A run that is cut off blocks its kind for two minutes (`RUN_LEASE_MS`).
- **Crons,** each mapped to its job in `scheduled` (`src/index.ts`):
  - every five minutes, MusicBrainz and Apple Music, side by side, as a fallback to manual runs;
  - at :17 each hour, the blob purge sweep;
  - at 3am, the backup.
- **MusicBrainz** (`src/enrichment/`) ports
  `MusicBrainzEnrichmentJob`.
  - Each run takes up to 25 waiting tracks, those tried least first. It
    waits `MUSICBRAINZ_INTERVAL_MS` (1,100 ms) before each request and
    stops after 45 s.
  - A 503 or 429 waits its `Retry-After` (at most 10 s) and tries again,
    since MusicBrainz's global limiter sheds load often.
  - Three refusals in a row, or no connection, stop the run. The track
    waits, with the try counted, and its tenth such try marks it failed.
  - Any other error marks it failed at once, as Rails' rescue does,
    including a 4xx MusicBrainz gives the search itself.
  - The score is Rails': title, artist, duration and a flat track-number
    term, with no album. Ties go to the first result, as Rails' `max_by`
    does.
  - Not a Cloudflare Queue: tests reach the Worker through a loopback, so
    a consumer would call musicbrainz.org mid-test. Workers bill CPU, not
    the waits.
  - Both enrichers share the run (`work-run.ts`): 25 at most, tried least
    first, 45 s, ten unavailable tries. A track MusicBrainz is done with
    queues `apple_music`, as Rails' `ensure` does. Expiring claims and per-kind
    run leases in `enrichment_claims` and `enrichment_runs` prevent overlapping
    or stale runners; their track and queue changes commit in one batch. These
    operational tables are not backed up, while `pending_work` remains durable.
    A result that can't be saved marks its track failed, and the run goes on.
- **Apple Music** (`apple-music.ts`, `apple-music-enricher.ts`) ports
  `AppleMusicEnrichmentJob`.
  - The search is the US catalog, five songs for the cleaned "artist
    title", signed with an ES256 developer token. The token is made each
    run from `APPLE_MUSIC_TEAM_ID`, `APPLE_MUSIC_KEY_ID` and
    `APPLE_MUSIC_PRIVATE_KEY` (the .p8). Until all three are set, the work
    waits.
  - A match files `apple_music_id` and `content_rating`, and the ISRC and
    release year only where the track has none.
  - A refused token (401, 403), 429, 5xx or no connection counts as
    unavailable, so wrong keys fail no track. Another 4xx fails the
    track.
  - The language guess from lyrics (`LanguageDetectorService`, the
    `whatlanguage` gem) isn't ported. Only the web UI's language filter
    reads it.
