import { ensureColumn } from "../../database.js";
import type { Migration } from "../migration.js";

export const sessionsParent: Migration = {
  name: "2026-12-22-sessions-parent",
  // The Session whose Agent spawned this one as a subagent. A subagent's Session reads its
  // approval mode through it, so a row whose parent is known is never looser than that parent.
  // Existing rows get NULL and keep the approval mode they store: a subagent's among them has its
  // parent looked up in the Traces when something first needs it (SessionManager.withParent).
  // Swap-safe: a pushed platform boots against the runtime's already-open database, so the column
  // has to arrive by a migration.
  swapSafe: true,
  up(db) {
    ensureColumn(db, "sessions", "parent_session_id", "TEXT");
  },
  // Not a DROP: schema.ts declares the column, and without it every subagent's Session would
  // read `allow-all` again.
  down() {},
};
