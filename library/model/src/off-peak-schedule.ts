/**
 * A peak/off-peak schedule read from outside the catalog: Penguin Go's model catalog sends one
 * per scheduled model, and web.db keeps the one each Project row was last synced with. Both
 * readers go through {@link offPeakScheduleOf}, so a stored schedule is held to the same rules
 * as one on the wire.
 *
 * The rules are stricter than the type: the usage aggregations write a schedule's offset, days
 * and hours into SQL as literals (peakExpr in the usage repo), so every number must be an
 * integer in range before it gets there, and a window boundary must be a whole hour, which is
 * all that SQL compares.
 */
import type { OffPeakDiscount } from "./model-catalog/catalog.js";

/** Largest zone offsets in use: UTC−12:00 and UTC+14:00, in minutes. */
const MIN_UTC_OFFSET_MINUTES = -12 * 60;
const MAX_UTC_OFFSET_MINUTES = 14 * 60;
const MAX_PEAK_WINDOWS = 24;

function isIntegerIn(value: unknown, min: number, max: number): value is number {
  return Number.isSafeInteger(value) && (value as number) >= min && (value as number) <= max;
}

/**
 * The schedule `value` spells, or undefined when it is not a valid one: a `rate` strictly
 * between 0 and 1, a whole-minute `utcOffsetMinutes` from −720 to 840, distinct ISO `peakDays`
 * (1–7), and `peakHours` as up to 24 whole-hour `[from, to)` windows with 0 ≤ from < to ≤ 24.
 */
export function offPeakScheduleOf(value: unknown): OffPeakDiscount | undefined {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const rate = raw.rate;
  if (typeof rate !== "number" || !Number.isFinite(rate) || rate <= 0 || rate >= 1) {
    return undefined;
  }
  if (!isIntegerIn(raw.utcOffsetMinutes, MIN_UTC_OFFSET_MINUTES, MAX_UTC_OFFSET_MINUTES)) {
    return undefined;
  }
  const days = raw.peakDays;
  if (
    !Array.isArray(days) ||
    days.length > 7 ||
    !days.every((day) => isIntegerIn(day, 1, 7)) ||
    new Set(days).size !== days.length
  ) {
    return undefined;
  }
  const hours = raw.peakHours;
  if (!Array.isArray(hours) || hours.length > MAX_PEAK_WINDOWS) return undefined;
  const windows: Array<readonly [number, number]> = [];
  for (const window of hours) {
    if (!Array.isArray(window) || window.length !== 2) return undefined;
    const [from, to] = window as unknown[];
    if (!isIntegerIn(from, 0, 23) || !isIntegerIn(to, 1, 24) || from >= to) return undefined;
    windows.push([from, to]);
  }
  return {
    rate,
    utcOffsetMinutes: raw.utcOffsetMinutes,
    peakDays: [...(days as number[])],
    peakHours: windows,
  };
}

/** Whether two schedules bill the same hours at the same rate (both absent counts as the same). */
export function sameOffPeakSchedule(
  a: OffPeakDiscount | undefined,
  b: OffPeakDiscount | undefined,
): boolean {
  if (a === undefined || b === undefined) return a === b;
  return (
    a.rate === b.rate &&
    a.utcOffsetMinutes === b.utcOffsetMinutes &&
    a.peakDays.length === b.peakDays.length &&
    a.peakDays.every((day, i) => b.peakDays[i] === day) &&
    a.peakHours.length === b.peakHours.length &&
    a.peakHours.every(([from, to], i) => b.peakHours[i]![0] === from && b.peakHours[i]![1] === to)
  );
}
