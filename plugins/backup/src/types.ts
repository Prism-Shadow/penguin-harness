/**
 * The wire shapes of Settings › Server › Backup & move: the backup plugin's own routes
 * (`/api/admin/backup*`, src/server/routes.ts and schedule-routes.ts) and its events on the user
 * channel, read by its web half (src/web/) and its CLI half. Types only, so the web half imports
 * them without any server code.
 *
 * The restore's state the same page shows (the last restore's report, the paused schedules and
 * bots, the data roots moved aside) comes from the host's `/api/admin/restore*` routes: restoring
 * is a platform step, not this plugin's.
 */

/** The parts of the install the backup dialog lists with their sizes. */
export type BackupPart =
  | "traces"
  | "agentState"
  | "workspaces"
  | "scratchpads"
  | "appData"
  | "plugins"
  | "logs"
  | "settings";

/** How many secrets the install holds, by kind: what is typed in again when none are carried. */
export interface BackupSecretKinds {
  /** Model API keys in the Projects' model configuration. */
  modelKeys: number;
  /** Model sign-ins (OAuth refresh tokens). */
  modelSignIns: number;
  /** Agents' vaults. */
  vaults: number;
  /** Messaging bots' credentials. */
  bots: number;
  /** Connected machines' SSH passwords. */
  sshPasswords: number;
  /** Plugin settings declared secret. */
  pluginSettings: number;
}

/** One backup, under way or ended. */
export interface BackupJob {
  id: string;
  state: "running" | "done" | "failed" | "cancelled";
  startedAt: string;
  endedAt?: string;
  /** The folder it is written into. */
  folder: string;
  /** It carries the secrets, encrypted. */
  secrets: boolean;
  /** Bytes read so far, and the estimate they are measured against. */
  bytesRead: number;
  estimatedBytes: number;
  /** The Project being read; null for the server's own folders and the database. */
  projectId: string | null;
  projectName: string | null;
  /** Conversations running when it began: their last turn may be incomplete. */
  runningSessions: number;
  /** Done: the file written, its size and how long it took. */
  file?: string;
  bytes?: number;
  ms?: number;
  /** Failed: why. */
  error?: { code: string; message: string };
}

/** GET /api/admin/backup: the page's state. */
export interface BackupStatus {
  /** The backup under way, or the last one this server made since it started. */
  job: BackupJob | null;
  /** Where the dialog proposes to save: the last folder used, else the person's Documents or home. */
  folder: string;
}

/** One Workspace outside the data root that the install's data names. */
export interface BackupOutsideWorkspace {
  path: string;
  /** Its size without dependency folders; null when it is not on this computer. */
  bytes: number | null;
}

/** GET /api/admin/backup/measure: what a backup would hold, measured now. */
export interface BackupMeasureResponse extends BackupStatus {
  /** Bytes by part; `logs` only when they are included. */
  parts: Record<BackupPart, number>;
  counts: { projects: number; agents: number; sessions: number };
  outside: BackupOutsideWorkspace[];
  /** How many secrets the install holds, by kind. */
  secrets: BackupSecretKinds;
  /** Free bytes where the proposed folder is (or its nearest existing parent); null when unknown. */
  freeBytes: number | null;
}

/** POST /api/admin/backup: start one. */
export interface BackupStartRequest {
  /** A folder on the server's computer. */
  folder: string;
  /** Carries the secrets, encrypted under it; absent for none. */
  passphrase?: string;
  /** Workspaces outside the data root to pack, by path (from the measure's `outside`). */
  includeWorkspaces: string[];
  includeLogs: boolean;
}

/** POST /api/admin/backup/reveal: show a file or folder in the file manager. */
export type BackupRevealRequest =
  /** The last backup's file. */
  | { target: "backup" }
  /** A data root moved aside by a restore, by its folder name. */
  | { target: "aside"; name: string };

/** The user-channel event an admin's page follows a backup by. */
export interface BackupJobEvent {
  type: "backup_job";
  job: BackupJob;
}

// ------------------------------------------------------------------------- automatic backups

/** How often automatic backups run. */
export type BackupEvery = "daily" | "weekly";

/** Automatic backups' settings, as the page edits them (the server's, one for the whole install). */
export interface BackupSchedule {
  enabled: boolean;
  /** A folder on the server's computer; it must exist when a backup runs. */
  folder: string;
  every: BackupEvery;
  /** The time of day, `HH:MM`, on the server's clock. */
  at: string;
  /** How many of its own backups the folder keeps, 1–100. */
  keep: number;
  /** The backups carry the secrets, encrypted to a key the passphrase opens. */
  secrets: boolean;
}

/** One automatic backup that ended. */
export interface BackupScheduleRun {
  /** When it began. */
  at: string;
  outcome: "done" | "failed" | "cancelled";
  /** Done: the file written and its size. */
  file?: string;
  bytes?: number;
  /** Failed: why. */
  error?: { code: string; message: string };
}

/** GET /api/admin/backup/schedule, and the answer of each of its writes. */
export interface BackupScheduleStatus {
  /** The settings; off, with the proposed folder, until they are first saved. */
  schedule: BackupSchedule;
  /** The last automatic backup of this install, whatever its outcome. */
  lastRun: BackupScheduleRun | null;
  /** The last one that wrote its file. */
  lastSuccess: BackupScheduleRun | null;
  /** Automatic backups that failed in a row since the last one that did not. */
  failures: number;
  /** When the next one runs; null while they are off. */
  nextRun: string | null;
  /** One is running now. */
  running: boolean;
  /** The page suggests turning them on: a backup was made by hand, they were never on, not dismissed. */
  suggest: boolean;
}

/** PUT /api/admin/backup/schedule. */
export interface BackupScheduleRequest extends BackupSchedule {
  /**
   * With `secrets`: a new passphrase, which makes a new key pair. Left out, the key the secrets
   * are encrypted to stays; turning secrets on needs one.
   */
  passphrase?: string;
}

/** The user-channel event an admin's page follows automatic backups by. */
export interface BackupScheduleEvent {
  type: "backup_schedule";
  status: BackupScheduleStatus;
}

// ---------------------------------------------------------------------------------- restore

/**
 * The report of the last restore (`<root>/restore-report.json`, core's `RestoreReport`), as far as
 * the page reads it.
 */
export interface RestoreReportView {
  restoredAt: string;
  archive: string;
  createdAt: string;
  source: { os: string; arch: string; root: string; version: string };
  counts: { projects: number; agents: number; sessions: number };
  aside: string | null;
  secrets: "restored" | "skipped" | "none";
  missingSecrets: string[];
  workspaces: Array<{ from: string; to: string | null; found: boolean }>;
  external: Array<{ from: string; to: string; keptInside: boolean }>;
  /** Files the disk could not hold under their names: where each was kept instead. */
  conflicts: Array<{ path: string; savedAs: string }>;
  /** Links that could not be made again. */
  links: Array<{ at: string; target: string }>;
  machines: string[];
  plugins: {
    reinstall: boolean;
    list: Array<{ name: string; version: string; source: string }>;
    failed?: string[];
    done?: boolean;
  };
  paused: boolean;
  runningSessions: string[];
  /** The page stopped showing it. */
  dismissedAt?: string;
}

/** Schedules and messaging bots waiting to be enabled after a restore. */
export interface RestoreWaiting {
  since: string;
  schedules: boolean;
  messaging: boolean;
}

/** A data root a restore moved aside (`<root-name>.before-restore-<time>`). */
export interface RestoreAside {
  name: string;
  path: string;
  bytes: number | null;
  modifiedAt: string;
}

/** GET /api/admin/restore (the host's), and the answer of each of its writes. */
export interface RestoreState {
  report: RestoreReportView | null;
  waiting: RestoreWaiting | null;
  aside: RestoreAside[];
}

/** POST /api/admin/restore/enable: both when the body names neither. */
export interface RestoreEnableRequest {
  schedules?: boolean;
  messaging?: boolean;
}
