/**
 * The restore's admin routes (routes.ts) on the wire: types only, re-exported through
 * `@prismshadow/penguin-server/api` (api/types.ts) for the Web App.
 *
 * The report is restated here rather than imported from core's restore module, which the Web App
 * cannot resolve (it carries the archive reader); routes.ts assigns core's `RestoreReport` to
 * {@link RestoreReportDto}, so the two cannot drift apart without a type error.
 */

/** `restore-report.json` (core's data-root-restore/report.ts), as the server answers it. */
export interface RestoreReportDto {
  restoredAt: string;
  /** The backup file restored from. */
  archive: string;
  createdAt: string;
  source: { os: string; arch: string; root: string; version: string };
  counts: { projects: number; agents: number; sessions: number };
  /** Where the data root that was here went; null when there was none. */
  aside: string | null;
  secrets: "restored" | "skipped" | "none";
  /** Where the secrets that are not back were (to type in again). */
  missingSecrets: string[];
  /** Workspaces outside the data root: where each is now, or null when left out or not found. */
  workspaces: Array<{ from: string; to: string | null; found: boolean }>;
  /** The Workspaces the backup carried, and where they were written. */
  external: Array<{ from: string; to: string; keptInside: boolean }>;
  /** Files whose names this disk could not hold, kept under `restored-conflicts/`. */
  conflicts: Array<{ path: string; savedAs: string }>;
  /** Links of the data root that could not be made again. */
  links: Array<{ at: string; target: string }>;
  /** Connected machines: their SSH keys and settings stay on the old computer. */
  machines: string[];
  plugins: {
    /** The system or the architecture changed: the server reinstalls them at its next start. */
    reinstall: boolean;
    list: Array<{ name: string; version: string; source: "registry" | "archive" }>;
    /** The plugins that could not be reinstalled (set once the server has tried). */
    failed?: string[];
    /** The server has tried reinstalling them. */
    done?: boolean;
  };
  /** Schedules and messaging bots did not run after the restore until enabled (see `waiting`). */
  paused: boolean;
  /** Sessions that were running when the backup was made: their last turn may be incomplete. */
  runningSessions: string[];
  /** When the person dismissed it on the Settings page; the page shows it no longer. */
  dismissedAt?: string;
}

/** What a restore still holds off (`server_settings` `restore:waiting`). */
export interface RestoreWaitingDto {
  /** When the restore ran (ISO). */
  since: string;
  /** The schedule scheduler and company mode's scheduler. */
  schedules: boolean;
  /** Every messaging binding's connection. */
  messaging: boolean;
}

/** A data root a restore moved aside, beside the current one. */
export interface RestoreAsideDto {
  name: string;
  path: string;
  /** Measured in the background: null until a later listing has the figure. */
  bytes: number | null;
  modifiedAt: string;
}

/** GET /api/admin/restore, and the answer of every write under it. */
export interface AdminRestoreResponse {
  /** The last restore's report; null when this data root was never restored. */
  report: RestoreReportDto | null;
  /** What is still held off; null when nothing is. */
  waiting: RestoreWaitingDto | null;
  /** The `<root-name>.before-restore-*` folders beside the data root, oldest first. */
  aside: RestoreAsideDto[];
}

/** POST /api/admin/restore/enable — the parts to enable; an empty body enables both. */
export interface AdminRestoreEnableRequest {
  schedules?: boolean;
  messaging?: boolean;
}
