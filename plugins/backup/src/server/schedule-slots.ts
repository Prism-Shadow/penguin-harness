/**
 * When automatic backups are due, on the server's local clock: every day at `at`, or every week at
 * `at` on the weekday of the anchor (the moment the schedule was last saved). A time the clock
 * skips (a daylight-saving change) runs at the time the clock shows instead, as `setHours` places it.
 *
 * - `previousSlot(t)` is the latest slot at or before `t`; `nextSlot(t)` the first one after it.
 * - A schedule is due when a slot has passed since both its last run began and the anchor: that is
 *   what makes a run missed while the server was off happen once, at the next start, and never
 *   the slots before the schedule was saved.
 */
import type { BackupEvery } from "../types.js";

/** What the slots are computed from. */
export interface SlotRule {
  every: BackupEvery;
  /** `HH:MM`. */
  at: string;
  /** The moment the schedule was saved: a weekly schedule runs on its weekday. */
  anchor: Date;
}

const DAY_MS = 86_400_000;

/** `HH:MM`, 00:00–23:59. */
export const TIME_OF_DAY = /^([01]\d|2[0-3]):([0-5]\d)$/;

function clock(at: string): { hours: number; minutes: number } {
  const m = TIME_OF_DAY.exec(at);
  if (m === null) throw new Error(`Not a time of day: ${at}`);
  return { hours: Number(m[1]), minutes: Number(m[2]) };
}

/** `at` on the calendar day of `day`, local time. */
function on(day: Date, at: string): Date {
  const { hours, minutes } = clock(at);
  const d = new Date(day.getFullYear(), day.getMonth(), day.getDate());
  d.setHours(hours, minutes, 0, 0);
  return d;
}

/** `day` moved by `n` calendar days (not 24-hour steps, so a daylight-saving change keeps the day). */
function addDays(day: Date, n: number): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + n, 12);
}

function isRunDay(rule: SlotRule, day: Date): boolean {
  return rule.every === "daily" || day.getDay() === rule.anchor.getDay();
}

/** The latest slot at or before `t`. */
export function previousSlot(rule: SlotRule, t: Date): Date {
  for (let back = 0; back <= 8; back += 1) {
    const day = addDays(t, -back);
    const slot = on(day, rule.at);
    if (isRunDay(rule, day) && slot.getTime() <= t.getTime()) return slot;
  }
  // Unreachable: a week back always holds a run day.
  return new Date(t.getTime() - 7 * DAY_MS);
}

/** The first slot after `t`. */
export function nextSlot(rule: SlotRule, t: Date): Date {
  for (let ahead = 0; ahead <= 8; ahead += 1) {
    const day = addDays(t, ahead);
    const slot = on(day, rule.at);
    if (isRunDay(rule, day) && slot.getTime() > t.getTime()) return slot;
  }
  return new Date(t.getTime() + 7 * DAY_MS);
}

/** Whether a slot has passed since `since` (the later of the last run's start and the anchor). */
export function isDue(rule: SlotRule, since: Date, now: Date): boolean {
  return previousSlot(rule, now).getTime() > since.getTime();
}
