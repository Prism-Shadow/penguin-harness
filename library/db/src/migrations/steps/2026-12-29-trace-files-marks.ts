import { ensureColumn } from "../../database.js";
import type { Migration } from "../migration.js";

export const traceFilesMarks: Migration = {
  name: "2026-12-29-trace-files-marks",
  // The places a read of a long Trace file can start from (library/trace trace-marks.ts). Derived
  // from the file: existing rows get NULL and the next read makes them.
  // Swap-safe: a pushed platform boots against the runtime's already-open database, so the column
  // has to arrive by a migration, and a predecessor build never reads it.
  swapSafe: true,
  up(db) {
    ensureColumn(db, "trace_files", "marks", "TEXT");
  },
  // Not a DROP: schema.ts declares the column, and without it no long conversation opens.
  down() {},
};
