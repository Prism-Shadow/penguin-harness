/**
 * The wire shapes of Settings › Server › Backup & move: the backup plugin's own routes
 * (`/api/admin/backup*`, src/server/routes.ts, restore-routes.ts and schedule-routes.ts) and its
 * events on the user channel, read by its web half (src/web/) and its CLI half. Types only, so the
 * web half imports them without any server code.
 *
 * The report is restated here rather than imported from src/restore/report.ts, which sits beside
 * the archive reader; restore-routes.ts assigns the report it reads to {@link RestoreReportDto},
 * so the two cannot drift apart without a type error.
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
  /** The data root holds no conversation yet: a restore would replace nothing in use. */
  fresh: boolean;
  /** An admin dismissed the desktop app's first-run notice (kept on the server, for every window). */
  firstRunDismissed: boolean;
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

// ------------------------------------------------------------------ restore as a shell step

/**
 * `penguin backup restore` run as the desktop shell's step for the page (src/cli/restore-step.ts):
 * its JSON lines. A dry run's result is `{plan}`, a restore's `{report}`; while a restore works,
 * each event is where it stands.
 */

/** One Workspace outside the data root the backup's data names. */
export interface RestoreWorkspaceView {
  /** Its path on the computer the backup was made on. */
  from: string;
  /** The place suggested on this computer (or the one `--map` gave); null when none. */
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

/** The step a restore is on. */
export type RestoreStepName = "unpack" | "secrets" | "paths" | "external" | "report" | "replace";

/** A restore's event: the step it is on, and the bytes read of the backup while it unpacks. */
export interface RestoreStepEvent {
  step: RestoreStepName;
  bytesRead?: number;
  totalBytes?: number;
}

/** A shell step's result: a dry run's plan, or a restore's report. */
export type RestoreStepResult = { plan: RestorePlanView } | { report: RestoreReportDto };
