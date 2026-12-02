import { ensureColumn } from "../../database.js";
import type { Migration } from "../migration.js";

export const usageRecordsInput: Migration = {
  name: "2026-12-02-usage-records-input",
  // Plain uncached prompt tokens, separated from `cache_write` so vendors with a cache-write
  // surcharge bill plain misses at `input` rather than `cache_write` (PRFC-0041). Historical
  // three-bucket rows default to 0 without rewriting existing records, keeping their total prompt
  // volume `(input + cache_read + cache_write)` intact. Swap-safe: an older build ignores the
  // column and writes 0 via the column's NOT NULL DEFAULT 0.
  swapSafe: true,
  up(db) {
    ensureColumn(db, "usage_records", "input", "INTEGER NOT NULL DEFAULT 0");
  },
  // Not a DROP: schema.ts declares the column, and dropping it would discard uncached prompt
  // token counts recorded since the upgrade.
  down() {},
};
