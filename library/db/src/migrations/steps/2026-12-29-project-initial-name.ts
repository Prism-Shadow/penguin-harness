import { ensureColumn, type Migration } from "../migration.js";

export const projectInitialName: Migration = {
  name: "2026-12-29-project-initial-name",
  swapSafe: true,
  up(db) {
    ensureColumn(db, "projects", "initial_name", "TEXT");
  },
  // Older builds ignore the column. Keep the names on rollback.
  down() {},
};
