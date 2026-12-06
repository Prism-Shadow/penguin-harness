/**
 * The RSI workbench migration moved to the workbenches domain package
 * (`@prismshadow/penguin-library-workbench`, `rsi-workbench-migration`); this path
 * re-exports it unchanged so the server's own import paths keep one site.
 */
export {
  INSTALL,
  migrateToRsiWorkbench,
  MIGRATION,
  MOVE,
  recordMigrated,
} from "@prismshadow/penguin-library-workbench/rsi-workbench-migration";
export type { RsiWorkbenchMigrationDeps } from "@prismshadow/penguin-library-workbench/rsi-workbench-migration";
