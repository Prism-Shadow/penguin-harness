/**
 * Step 12: the restore report (`<root>/restore-report.json`), what the desktop app, the Settings
 * page and the CLI show once the data root is back: what was restored, and what the person still
 * has to do — the secrets to type in again, the machines whose SSH setup stays behind, the
 * Workspaces not found, the plugins to reinstall, the websites to sign in to again — and that
 * schedules and messaging bots wait to be enabled.
 *
 * The server reads it at start for the plugins to reinstall (when the system or the architecture
 * changed) and records the outcome in it (`plugins.done`, `plugins.failed`), and the Settings
 * page records its dismissal (`dismissedAt`); it is replaced by the next restore.
 */
import fs from "node:fs/promises";
import path from "node:path";
import type { BackupPlugin } from "../backup/format.js";
import type { UnrestoredLink } from "./steps/paths.js";
import type { RestoredConflict } from "./steps/unpack.js";

export const RESTORE_REPORT_FILE = "restore-report.json";

export interface RestoreReport {
  restoredAt: string;
  /** The backup file restored from. */
  archive: string;
  createdAt: string;
  source: { os: string; arch: string; root: string; version: string };
  counts: { projects: number; agents: number; sessions: number };
  /** Where the data root that was here went; null when there was none. */
  aside: string | null;
  /** `restored`: put back; `skipped`: the person skipped them; `none`: the backup carried none. */
  secrets: "restored" | "skipped" | "none";
  /** Where the secrets that are not back were (to type in again). */
  missingSecrets: string[];
  /** Workspaces outside the data root: where each is now, or null when left out or not found. */
  workspaces: Array<{ from: string; to: string | null; found: boolean }>;
  /** The Workspaces the backup carried, and where they were written. */
  external: Array<{ from: string; to: string; keptInside: boolean }>;
  /** Files whose names the target disk could not hold, kept under `restored-conflicts/`. */
  conflicts: RestoredConflict[];
  /** Links of the data root that could not be made again. */
  links: UnrestoredLink[];
  /** Connected machines: their SSH keys and settings stay on the old computer. */
  machines: string[];
  plugins: {
    /** The system or the architecture changed: the server reinstalls them at its next start. */
    reinstall: boolean;
    list: BackupPlugin[];
    /** Filled by the server once it has tried: the plugins that could not be reinstalled. */
    failed?: string[];
    done?: boolean;
  };
  /** Schedules and messaging bots do not run until the person enables them. */
  paused: boolean;
  /** Sessions that were running when the backup was made: their last turn may be incomplete. */
  runningSessions: string[];
  /** When the person dismissed the report on the Settings page (ISO); the file stays. */
  dismissedAt?: string;
}

export function restoreReportPath(root: string): string {
  return path.join(root, RESTORE_REPORT_FILE);
}

export async function writeRestoreReport(dir: string, report: RestoreReport): Promise<void> {
  const file = restoreReportPath(dir);
  await fs.writeFile(`${file}.tmp`, `${JSON.stringify(report, null, 2)}\n`);
  await fs.rename(`${file}.tmp`, file);
}

/** The report of the last restore into `root`; null when there was none. */
export async function readRestoreReport(root: string): Promise<RestoreReport | null> {
  try {
    return JSON.parse(await fs.readFile(restoreReportPath(root), "utf8")) as RestoreReport;
  } catch {
    return null;
  }
}
