/**
 * web.db as the layout migration's store of stored paths (core's state/layout-migration/,
 * PRFC-0034). The table of columns is the db library's registry (`recorded-paths`), shared with
 * the restore from a backup.
 *
 * Compatibility owner: core's `state/layout-migration/` owner, removed with the migration at 1.0.
 */
import type { DatabaseSync } from "node:sqlite";
import type { LayoutStore } from "@prismshadow/penguin-core";
import { rewriteWebDbPaths } from "@prismshadow/penguin-library-db/recorded-paths";

export { rewriteWebDbPaths };

/** web.db as the layout migration's store of stored paths. */
export function webDbPathStore(db: DatabaseSync): LayoutStore {
  return { rewritePaths: (moves) => rewriteWebDbPaths(db, moves) };
}
