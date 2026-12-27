import { railsTimestamp } from "../lib/rails-time";

// The work the Mac worker does, by what Rails does it with:
// - tags: an upload's tags (MetadataExtractor, in the request). Details say what the client gave, which
//   wins over the tags, and whether the tags' picture becomes the album's cover (CoverArtAttachJob).
// - audio_details: the duration and bitrate of audio attached to a track (TrackAudioAttachmentService).
// - convert_audio: AudioConversionJob, for a new track in a format it converts.
// - loudness: LoudnessAnalysisJob, for any other new track, and after each conversion.
// - convert_video: VideoConversionJob, for a video filed processing.
// - musicbrainz: MusicBrainzEnrichmentJob, for every new track.
// - apple_music: AppleMusicEnrichmentJob, for each track MusicBrainz is done with.
// The Worker does the last two itself, on manual runs and a five-minute fallback cron (src/enrichment); the rest are the Mac worker's.
export type WorkKind =
  "tags" | "audio_details" | "convert_audio" | "loudness" | "convert_video" | "musicbrainz" | "apple_music";

// What GET /api/import/work offers the Mac worker.
export const MAC_KINDS: WorkKind[] = ["tags", "audio_details", "convert_audio", "loudness", "convert_video"];

export interface TagWork {
  given: Record<string, string | number>;
  cover: boolean;
}

// AudioConversionJob::CONVERTIBLE_FORMATS.
export const CONVERTIBLE_FORMATS = new Set(["webm", "ogg", "wav", "aac", "wma"]);

// A row of pending_work for the record `idSql` names (a literal id, or a subselect such as the newest
// row's), to go in the same batch as the write that calls for it.
export function queueWork(
  db: D1Database,
  kind: WorkKind,
  record: { type: "Track" | "Video"; idSql: string },
  details: unknown = null,
): D1PreparedStatement {
  const now = railsTimestamp(new Date());
  return db
    .prepare(
      `INSERT INTO "pending_work" ("kind", "record_type", "record_id", "details", "created_at", "updated_at")
       VALUES (?, ?, ${record.idSql}, ?, ?, ?)`,
    )
    .bind(kind, record.type, details === null ? null : JSON.stringify(details), now, now);
}

// Track's after_create_commit for a track filed with audio: its tags first when they weren't read, then
// AudioConversionJob for a format it converts, else LoudnessAnalysisJob; and MusicBrainzEnrichmentJob.
export function newTrackWork(
  db: D1Database,
  idSql: string,
  fileFormat: string | number | null | undefined,
  tags?: TagWork,
): D1PreparedStatement[] {
  const record = { type: "Track" as const, idSql };
  const converts = typeof fileFormat === "string" && CONVERTIBLE_FORMATS.has(fileFormat);
  return [
    ...(tags ? [queueWork(db, "tags", record, tags)] : []),
    queueWork(db, converts ? "convert_audio" : "loudness", record),
    queueEnrichment(db, idSql),
  ];
}

// Every new track follows the same MusicBrainz → Apple Music enrichment path.
export function queueEnrichment(db: D1Database, idSql: string): D1PreparedStatement {
  return queueWork(db, "musicbrainz", { type: "Track", idSql });
}
