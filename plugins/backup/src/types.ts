/**
 * The wire shapes of the backup plugin's restore routes (`/api/admin/backup/restore*`,
 * src/server/restore-routes.ts), read by its web half. Types only, so the web half imports them
 * without any server code.
 *
 * The report is restated here rather than imported from src/restore/report.ts, which sits beside
 * the archive reader; restore-routes.ts assigns the report it reads to {@link RestoreReportDto},
 * so the two cannot drift apart without a type error.
 */

/** `restore-report.json` (src/restore/report.ts), as the server answers it. */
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
  /** Schedules and messaging bots did not start after the restore until enabled (see `held`). */
  paused: boolean;
  /** Sessions that were running when the backup was made: their last turn may be incomplete. */
  runningSessions: string[];
  /** When the person dismissed it on the Settings page; the page shows it no longer. */
  dismissedAt?: string;
}

/** A background part the server holds at boot until it is enabled. */
export type RestoreHeldPart = "schedules" | "messaging";

/** What the server still holds at boot (the host's start holds). */
export interface RestoreHeldDto {
  /** When the hold was written (ISO): when the restore ran. */
  since: string;
  parts: RestoreHeldPart[];
}

/** A data root a restore moved aside, beside the current one. */
export interface RestoreAsideDto {
  name: string;
  path: string;
  /** Measured in the background: null until a later listing has the figure. */
  bytes: number | null;
  modifiedAt: string;
}

/** GET /api/admin/backup/restore, and the answer of every write under it. */
export interface AdminRestoreResponse {
  /** The last restore's report; null when this data root was never restored. */
  report: RestoreReportDto | null;
  /** What is still held at boot; null when nothing is. */
  held: RestoreHeldDto | null;
  /** The `<root-name>.before-restore-*` folders beside the data root, oldest first. */
  aside: RestoreAsideDto[];
}

/** POST /api/admin/backup/restore/enable — the parts to enable; an empty body enables both. */
export interface AdminRestoreEnableRequest {
  schedules?: boolean;
  messaging?: boolean;
}
