/**
 * The backup dialog's choices and what they add up to, apart from how they are drawn:
 *
 * - the estimate: every part the backup holds, the logs only when included, plus each Workspace
 *   outside the data root that is ticked;
 * - the secrets: carried when a passphrase is typed, and then only once it is typed the same way
 *   twice;
 * - whether the backup can start: a folder is named, the passphrases agree, and — where the
 *   measurement knows the free space of the proposed folder — it fits.
 */
import type { BackupMeasureResponse, BackupPart, BackupStartRequest } from "../types";

export interface BackupForm {
  folder: string;
  includeLogs: boolean;
  /** Workspaces outside the data root to pack, by path. */
  workspaces: ReadonlySet<string>;
  passphrase: string;
  again: string;
}

/** The form as the dialog opens on a measurement: nothing outside ticked, no logs, no secrets. */
export function initialForm(measure: Pick<BackupMeasureResponse, "folder">): BackupForm {
  return {
    folder: measure.folder,
    includeLogs: false,
    workspaces: new Set(),
    passphrase: "",
    again: "",
  };
}

/** The parts the dialog lists, in its order; the logs only when they hold something. */
export const LISTED_PARTS: readonly Exclude<BackupPart, "logs">[] = [
  "traces",
  "agentState",
  "workspaces",
  "scratchpads",
  "appData",
  "plugins",
  "settings",
];

/** The bytes the backup would read with these choices. */
export function estimateBytes(measure: BackupMeasureResponse, form: BackupForm): number {
  let total = 0;
  for (const part of LISTED_PARTS) total += measure.parts[part] ?? 0;
  if (form.includeLogs) total += measure.parts.logs ?? 0;
  for (const ws of measure.outside) {
    if (form.workspaces.has(ws.path) && ws.bytes !== null) total += ws.bytes;
  }
  return total;
}

/** The two passphrases differ (only once the second one is being typed). */
export function passphraseMismatch(form: BackupForm): boolean {
  return form.again !== "" && form.passphrase !== form.again;
}

/** The free space falls short of the estimate, at the folder the measurement looked at. */
export function lacksSpace(measure: BackupMeasureResponse, form: BackupForm): boolean {
  return (
    measure.freeBytes !== null &&
    form.folder.trim() === measure.folder &&
    measure.freeBytes < estimateBytes(measure, form)
  );
}

export function canStart(measure: BackupMeasureResponse, form: BackupForm): boolean {
  if (form.folder.trim() === "") return false;
  if (form.passphrase !== "" && form.passphrase !== form.again) return false;
  return !lacksSpace(measure, form);
}

/** The request the form starts. */
export function startRequest(form: BackupForm): BackupStartRequest {
  return {
    folder: form.folder.trim(),
    ...(form.passphrase !== "" ? { passphrase: form.passphrase } : {}),
    includeWorkspaces: [...form.workspaces],
    includeLogs: form.includeLogs,
  };
}
