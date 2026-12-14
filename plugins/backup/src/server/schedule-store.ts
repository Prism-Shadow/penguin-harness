/**
 * Where automatic backups keep what they know, in the server's settings (web.db's
 * `server_settings`, one value per key, JSON):
 *
 * - `backup:schedule` — the settings the page saves, and the X25519 public key the secrets are
 *   encrypted to with its private half sealed under the passphrase (core's
 *   `createBackupRecipient`). The passphrase itself is never stored.
 * - `backup:schedule-record` — this install's runs: the moment the schedule was saved (a weekly
 *   schedule's weekday, and no slot before it is ever caught up), the last run and the last
 *   success, the failures in a row. It names the install it belongs to (`installId`): a restored
 *   data root is another install — its `install-id` is never in a backup — and starts a record of
 *   its own instead of reading the old computer's.
 * - `backup:schedule-suggestion` — the page's suggestion to turn them on was dismissed.
 *
 * What is read back is checked field by field; a value that does not parse reads as never set.
 */
import type { BackupRecipient } from "@prismshadow/penguin-core/backup";
import type { BackupSchedule, BackupScheduleRun } from "../types.js";
import { TIME_OF_DAY } from "./schedule-slots.js";

export const SCHEDULE_KEY = "backup:schedule";
export const RECORD_KEY = "backup:schedule-record";
export const SUGGESTION_KEY = "backup:schedule-suggestion";

/** The part of the server's settings automatic backups read and write. */
export interface ScheduleSettings {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

/** The settings as stored: the page's, and the key the secrets are encrypted to. */
export interface StoredSchedule extends BackupSchedule {
  recipient?: BackupRecipient;
}

/** This install's runs. */
export interface ScheduleRecord {
  installId: string | null;
  /** When the schedule was saved, or this record begun (ISO). */
  since: string;
  lastRun: BackupScheduleRun | null;
  lastSuccess: BackupScheduleRun | null;
  failures: number;
}

export const KEEP_MIN = 1;
export const KEEP_MAX = 100;
export const KEEP_DEFAULT = 7;
export const AT_DEFAULT = "12:00";

function parse(raw: string | null): Record<string, unknown> | null {
  if (raw === null || raw === "") return null;
  try {
    const v: unknown = JSON.parse(raw);
    return v !== null && typeof v === "object" && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function isRecipient(v: unknown): v is BackupRecipient {
  const r = v as Partial<BackupRecipient> | null;
  return (
    r !== null &&
    typeof r === "object" &&
    typeof r.publicKey === "string" &&
    r.privateKey !== null &&
    typeof r.privateKey === "object"
  );
}

export function isKeep(n: unknown): n is number {
  return typeof n === "number" && Number.isInteger(n) && n >= KEEP_MIN && n <= KEEP_MAX;
}

/** The stored settings, or null when they were never saved (or do not parse). */
export function readSchedule(settings: ScheduleSettings): StoredSchedule | null {
  const v = parse(settings.get(SCHEDULE_KEY));
  if (v === null) return null;
  const { enabled, folder, every, at, keep, secrets, recipient } = v;
  if (
    typeof enabled !== "boolean" ||
    typeof folder !== "string" ||
    (every !== "daily" && every !== "weekly") ||
    typeof at !== "string" ||
    !TIME_OF_DAY.test(at) ||
    !isKeep(keep) ||
    typeof secrets !== "boolean"
  ) {
    return null;
  }
  // Secrets without the key they are encrypted to cannot be written: they read as off.
  const key = secrets && isRecipient(recipient) ? recipient : undefined;
  return {
    enabled,
    folder,
    every,
    at,
    keep,
    secrets: key !== undefined,
    ...(key !== undefined ? { recipient: key } : {}),
  };
}

export function writeSchedule(settings: ScheduleSettings, schedule: StoredSchedule): void {
  settings.set(SCHEDULE_KEY, JSON.stringify(schedule));
}

function isRun(v: unknown): v is BackupScheduleRun {
  const r = v as Partial<BackupScheduleRun> | null;
  return (
    r !== null &&
    typeof r === "object" &&
    typeof r.at === "string" &&
    (r.outcome === "done" || r.outcome === "failed" || r.outcome === "cancelled")
  );
}

/** This install's record; a fresh one (begun `now`) when there is none of this install's. */
export function readRecord(
  settings: ScheduleSettings,
  installId: string | null,
  now: Date,
): ScheduleRecord {
  const v = parse(settings.get(RECORD_KEY));
  if (
    v !== null &&
    (v.installId ?? null) === installId &&
    typeof v.since === "string" &&
    Number.isFinite(Date.parse(v.since))
  ) {
    return {
      installId,
      since: v.since,
      lastRun: isRun(v.lastRun) ? v.lastRun : null,
      lastSuccess: isRun(v.lastSuccess) ? v.lastSuccess : null,
      failures:
        typeof v.failures === "number" && Number.isInteger(v.failures) && v.failures > 0
          ? v.failures
          : 0,
    };
  }
  const fresh: ScheduleRecord = {
    installId,
    since: now.toISOString(),
    lastRun: null,
    lastSuccess: null,
    failures: 0,
  };
  writeRecord(settings, fresh);
  return fresh;
}

export function writeRecord(settings: ScheduleSettings, record: ScheduleRecord): void {
  settings.set(RECORD_KEY, JSON.stringify(record));
}

export function suggestionDismissed(settings: ScheduleSettings): boolean {
  return settings.get(SUGGESTION_KEY) === "dismissed";
}

export function dismissSuggestion(settings: ScheduleSettings): void {
  settings.set(SUGGESTION_KEY, "dismissed");
}
