/**
 * Restoring a data root from a backup (PRFC-0049), as the CLI's `penguin restore` and the desktop
 * app run it: core's data-root-restore with web.db's half (web-db-store.ts). Exported as
 * `@prismshadow/penguin-server/restore`, with no side effect on import — it starts nothing,
 * listens on nothing — so a caller need not load the package entry, which starts the server.
 *
 * It runs only while no server holds the data root, like `reset-admin-password`: the restore
 * replaces web.db with the backup's.
 */
import { VERSION } from "@prismshadow/penguin-core";
import {
  previewRestore,
  restoreDataRoot,
  type RestoreOptions,
  type RestorePlan,
  type RestoreReport,
} from "@prismshadow/penguin-core/restore";
import { webDbRestoreStore } from "./web-db-store.js";

export {
  RestoreError,
  existingRoot,
  readRestoreReport,
  stagingDir,
  type ExistingRoot,
  type RestoreErrorCode,
  type RestorePlan,
  type RestoreProgress,
  type RestoreReport,
  type RestoreWorkspace,
} from "@prismshadow/penguin-core/restore";
export {
  BackupFormatError,
  readBackupManifest,
  verifyBackup,
  type BackupManifest,
  type BackupVerification,
} from "@prismshadow/penguin-core/backup";
export { RESTORE_WAITING_KEY } from "./web-db-store.js";

/**
 * What a restore of `archive` into `root` would do; refuses as the restore would. `stopping` is
 * the process of the server the caller stops before restoring (the desktop app's own), which the
 * preview passes over while it still runs.
 */
export function previewBackupRestore(opts: {
  archive: string;
  root: string;
  home?: string;
  stopping?: number;
}): Promise<RestorePlan> {
  return previewRestore({ ...opts, store: webDbRestoreStore(), appVersion: VERSION });
}

/** Restores the backup at `archive` into the data root at `root`, replacing it. */
export function restoreBackup(
  opts: Omit<RestoreOptions, "store" | "appVersion">,
): Promise<RestoreReport> {
  return restoreDataRoot({ ...opts, store: webDbRestoreStore(), appVersion: VERSION });
}
