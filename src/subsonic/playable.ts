import { and, eq } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import { activeStorageAttachments as audioFile } from "../db/schema";

// A track is playable once its audio is attached: Rails' Track.streamable, an inner join
// on active_storage_attachments for record_type 'Track' and name 'audio_file'.
export { audioFile };

export const audioFileOf = (trackId: SQLiteColumn) =>
  and(eq(audioFile.recordType, "Track"), eq(audioFile.name, "audio_file"), eq(audioFile.recordId, trackId));
