/**
 * The automatic backups form's draft and what it adds up to, apart from how it is drawn:
 *
 * - the draft is the saved settings plus two passphrase boxes, empty; the number of backups to
 *   keep is held as typed;
 * - turning the secrets on needs a passphrase typed the same way twice; with them already on, the
 *   boxes left empty keep the passphrase, and one typed (twice) makes a new key;
 * - turned off, the form saves only that: the fields it hides keep their saved values;
 * - Save waits for a folder, a number of backups to keep between 1 and 100, and the passphrase.
 */
import type { BackupEvery, BackupSchedule, BackupScheduleRequest } from "../types";

export interface ScheduleDraft {
  enabled: boolean;
  folder: string;
  every: BackupEvery;
  at: string;
  /** As typed. */
  keep: string;
  secrets: boolean;
  passphrase: string;
  again: string;
}

export const KEEP_MIN = 1;
export const KEEP_MAX = 100;

export function draftOf(schedule: BackupSchedule): ScheduleDraft {
  return {
    enabled: schedule.enabled,
    folder: schedule.folder,
    every: schedule.every,
    at: schedule.at,
    keep: String(schedule.keep),
    secrets: schedule.secrets,
    passphrase: "",
    again: "",
  };
}

/** The number of backups to keep, or null when what is typed is not one. */
export function keepOf(draft: ScheduleDraft): number | null {
  const text = draft.keep.trim();
  const n = /^\d+$/.test(text) ? Number(text) : Number.NaN;
  return Number.isInteger(n) && n >= KEEP_MIN && n <= KEEP_MAX ? n : null;
}

/** The passphrase boxes are shown: secrets on. */
export function asksPassphrase(draft: ScheduleDraft): boolean {
  return draft.enabled && draft.secrets;
}

/** A passphrase must be typed: the secrets are being turned on. */
export function needsPassphrase(draft: ScheduleDraft, saved: BackupSchedule): boolean {
  return asksPassphrase(draft) && !saved.secrets;
}

/** The two passphrases differ (once the second one is being typed). */
export function passphraseMismatch(draft: ScheduleDraft): boolean {
  return asksPassphrase(draft) && draft.again !== "" && draft.passphrase !== draft.again;
}

export function canSave(draft: ScheduleDraft, saved: BackupSchedule): boolean {
  if (!draft.enabled) return true;
  if (draft.folder.trim() === "" || draft.at === "" || keepOf(draft) === null) return false;
  if (!asksPassphrase(draft)) return true;
  if (draft.passphrase === "" && draft.again === "") return !needsPassphrase(draft, saved);
  return draft.passphrase !== "" && draft.passphrase === draft.again;
}

/** The request the form saves. */
export function scheduleRequest(
  draft: ScheduleDraft,
  saved: BackupSchedule,
): BackupScheduleRequest {
  if (!draft.enabled) return { ...saved, enabled: false };
  return {
    enabled: true,
    folder: draft.folder.trim(),
    every: draft.every,
    at: draft.at,
    keep: keepOf(draft) ?? saved.keep,
    secrets: draft.secrets,
    ...(draft.secrets && draft.passphrase !== "" ? { passphrase: draft.passphrase } : {}),
  };
}
