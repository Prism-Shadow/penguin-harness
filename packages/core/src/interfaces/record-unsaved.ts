/**
 * The mark a Trace keeps in the place of a record the disk refused, once another record is behind
 * it and unless the disk is too full even for that (trace/writer.ts): an `event_msg` with this payload type and nothing else. It leaves the file
 * when the record takes its line, or stays, when the process ended before that. Importable by the
 * Web App at run time, whose page reads a history that held one again from the start.
 */
import type { AmspRecord } from "@prismshadow/amsp/records";

export const RECORD_UNSAVED = "record_unsaved";

/** Whether a record is the mark of one that isn't saved. */
export function isRecordUnsaved(record: AmspRecord): boolean {
  return (record.payload as { type?: string }).type === RECORD_UNSAVED;
}
