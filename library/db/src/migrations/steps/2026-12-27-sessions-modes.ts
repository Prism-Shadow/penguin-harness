import { ensureColumn, type Migration } from "../migration.js";

export const sessionsModes: Migration = {
  name: "2026-12-27-sessions-modes",
  // The modes that are on in the conversation (JSON list of plugin names). NULL = none, which is
  // how every existing row reads, so nothing is rewritten. Swap-safe: a pushed platform boots
  // against the runtime's already-open database, so the column has to arrive by a migration.
  swapSafe: true,
  up(db) {
    ensureColumn(db, "sessions", "modes", "TEXT");
  },
  // Not a DROP: schema.ts declares the column, and dropping it would switch every mode off.
  down() {},
};
