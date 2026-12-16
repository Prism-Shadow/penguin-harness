import { ensureColumn } from "../../database.js";
import type { Migration } from "../migration.js";

export const usageRecordsModalities: Migration = {
  name: "2026-12-09-usage-records-modalities",
  // A request's buckets split by modality (token_usage.request.modalities), so an image's or a
  // video's Tokens and a billed tool call are priced at their own rates. Every existing row is
  // all text with no tool call, which NULL says, so nothing is rewritten. Swap-safe: a pushed
  // platform boots against the runtime's already-open database, and the predecessor never names
  // the column.
  swapSafe: true,
  up(db) {
    ensureColumn(db, "usage_records", "modalities", "TEXT");
  },
  // Not a DROP: schema.ts declares the column, and dropping it would price every image and tool
  // call recorded since as text.
  down() {},
};
