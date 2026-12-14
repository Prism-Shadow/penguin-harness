/**
 * The restore bridge's wire: its IPC channels and what crosses them, shared by the main process's
 * end (backup-restore.ts) and the preload's (preload.ts). Imports nothing, so the sandboxed preload
 * can bundle it: it may require nothing but Electron's renderer modules.
 *
 * Restoring replaces the whole data root while no server holds it (PRFC-0049), so it cannot be a
 * route of the server the page talks to: the page draws the steps (the backup plugin's web half,
 * plugins/backup/src/web/restore-bridge.ts mirrors these shapes) and this process does the parts
 * only it can — the system's open and folder dialogs, reading the backup's summary, stopping its
 * own server, restoring, and starting the server again. No path to restore from ever comes from
 * the page: `start` restores the file this process's own open dialog returned.
 */

export const RESTORE_CHANNEL = {
  /** invoke → boolean: this launch found a data root with no conversation in it. */
  firstRun: "penguin-restore:first-run",
  /** invoke → RestoreChoice | null: the open dialog, then the backup's summary. */
  chooseBackup: "penguin-restore:choose-backup",
  /** invoke(RestoreFolderRequest) → string | null: the folder dialog. */
  chooseFolder: "penguin-restore:choose-folder",
  /** send(RestoreStartRequest): restore the chosen backup. */
  start: "penguin-restore:start",
  /** invoke → RestoreRunState: where a restore stands (a page loaded during or after one). */
  state: "penguin-restore:state",
  /** send: forget the chosen backup, a finished restore's state, and a failed one's staging. */
  reset: "penguin-restore:reset",
  /** main → page: each change of the run's state. */
  update: "penguin-restore:update",
} as const;

/** A refusal or a failure, in the restore's words (core's RestoreError codes, or `failed`). */
export interface RestoreFailure {
  code: string;
  message: string;
}

/** One Workspace outside the data root the backup's data names. */
export interface RestoreWorkspaceView {
  /** Its path on the computer the backup was made on. */
  from: string;
  /** The place suggested on this computer; null when none can be guessed. */
  suggested: string | null;
  /** The backup carries its files. */
  packed: boolean;
}

/** What the page shows before anything is written: the backup's summary and the plan. */
export interface RestorePlanView {
  createdAt: string;
  source: { os: string; arch: string; root: string; home: string };
  /** The app version that made the backup, and this one. */
  version: string;
  appVersion: string;
  versionDiffers: boolean;
  counts: { projects: number; agents: number; sessions: number };
  /** The backup file's size. */
  bytes: number;
  /** The backup carries its secrets, encrypted. */
  secrets: boolean;
  /** What the data root holds now. */
  existing: "none" | "fresh" | "in_use";
  /** Where the current data root is moved, when it holds anything. */
  aside: string | null;
  /** This computer's data root. */
  root: string;
  workspaces: RestoreWorkspaceView[];
}

/** The open dialog's answer: the backup's plan, or why this build will not restore it. */
export type RestoreChoice =
  | { ok: true; file: string; plan: RestorePlanView }
  | { ok: false; file: string; error: RestoreFailure };

export interface RestoreFolderRequest {
  /** Where the dialog opens; the home folder when absent or gone. */
  defaultPath?: string;
}

export interface RestoreStartRequest {
  /** The passphrase of the backup's secrets. */
  passphrase?: string;
  /** Restore without the secrets: they are typed in again afterwards. */
  skipSecrets?: boolean;
  /** Where each Workspace outside the data root goes, by its old path; null leaves it out. */
  map?: Record<string, string | null>;
}

/** The step a restore is on (core's RestoreProgress steps). */
export type RestoreStep = "unpack" | "secrets" | "paths" | "external" | "report" | "replace";

/**
 * Where a restore stands. `stopping` and `starting` are the app's own server going down and coming
 * back; `done` carries the restore report (core's RestoreReport, as JSON) and lasts until the page
 * acknowledges it with `reset`, so a page that reloads while the server comes back still shows it.
 */
export type RestoreRunState =
  | { phase: "idle" }
  | { phase: "stopping" }
  | { phase: "restoring"; step: RestoreStep; bytesRead?: number; totalBytes?: number }
  | { phase: "starting" }
  | { phase: "done"; report: Record<string, unknown> }
  | { phase: "failed"; error: RestoreFailure };
