/**
 * When a scheduled task or a calendar event runs, as a person sets it and as a list says it: the
 * file's `start_at`, `period`, `days` and `end_at` (library/session/src/schedule-file.ts) on one
 * side, five choices and a sentence on the other. Pure: "now" comes from the caller, the words from
 * the active dictionary. `WhenField` (components/ui/when-field.tsx) draws the choices.
 */
import type { ScheduleItem } from "@prismshadow/penguin-server/api";
import type { Locale } from "../state/locale";
import { formatMonthDay, localYmd } from "./format";
import { S } from "./strings";

/** A day as `days` writes it: "mon". */
export type ScheduleDay = NonNullable<ScheduleItem["days"]>[number];

/** The fields of a stored task that say when it runs. */
export interface WhenStored {
  startAt: string;
  period?: string;
  days?: ScheduleDay[];
  endAt?: string;
}

/** The same in the reader's own clock: the pickers' `YYYY-MM-DDTHH:mm`, "" where nothing is set. */
export interface When {
  startAt: string;
  /** `30m`, `12h`, `1d`; "" runs once. A bare unit (`h`) is a number still to be typed. */
  period: string;
  /** Kept to these days of the week (with `1d`), counted on the reader's clock. */
  days: ScheduleDay[];
  endAt: string;
}

/** The ways the field offers to repeat. */
export type Repeat = "once" | "daily" | "workdays" | "weekly" | "every";
export const REPEATS: readonly Repeat[] = ["once", "daily", "workdays", "weekly", "every"];

/** The week from Monday, as both languages' work week starts. */
export const WEEK_DAYS: readonly ScheduleDay[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const WORK_DAYS = WEEK_DAYS.slice(0, 5);
/** As `Date.getDay` counts them. */
const FROM_SUNDAY: readonly ScheduleDay[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

const HOUR = 60;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const MIN_PERIOD = 5;

const pad = (n: number) => String(n).padStart(2, "0");
const dayOf = (d: Date): ScheduleDay => FROM_SUNDAY[d.getDay()]!;
const inWeek = (days: readonly ScheduleDay[]) => WEEK_DAYS.filter((day) => days.includes(day));
const isWorkWeek = (days: readonly ScheduleDay[]) => inWeek(days).join() === WORK_DAYS.join();

/** The time as the kit's time field shows it, so the field and the sentence agree: 9:00, 9:00 AM. */
const clockTime = (d: Date, locale: Locale) =>
  new Intl.DateTimeFormat(locale === "zh" ? "zh-CN" : "en-US", {
    hour: "numeric",
    minute: "2-digit",
  }).format(d);

/** An instant as the pickers write it, on the reader's clock; "" for none or an unreadable one. */
export function toLocalInput(iso: string | undefined): string {
  if (iso === undefined) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : `${localYmd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** A picker's value as an instant that keeps the reader's offset, which `days` are counted at. */
export function toInstant(local: string): string {
  const minutes = -new Date(local).getTimezoneOffset();
  const ahead = Math.abs(minutes);
  return `${local}:00${minutes < 0 ? "-" : "+"}${pad(Math.floor(ahead / 60))}:${pad(ahead % 60)}`;
}

/** A `30m` / `12h` / `7d` period in minutes, the server's grammar; null for anything else. */
export function periodMinutes(raw: string): number | null {
  const m = /^(\d+)([mhd])$/.exec(raw.trim());
  if (!m || Number(m[1]) === 0) return null;
  return Number(m[1]) * (m[2] === "m" ? 1 : m[2] === "h" ? HOUR : DAY);
}

/** Stored days on the reader's clock: another offset can put the same hour on the day beside it. */
function daysHere(startAt: string, days: readonly ScheduleDay[]): ScheduleDay[] {
  const start = new Date(startAt);
  const written = /^\d{4}-\d{2}-\d{2}/.exec(startAt);
  if (written === null || Number.isNaN(start.getTime())) return inWeek(days);
  const shift = start.getDay() - new Date(`${written[0]}T00:00:00`).getDay() + 7;
  return inWeek(days.map((day) => FROM_SUNDAY[(FROM_SUNDAY.indexOf(day) + shift) % 7]!));
}

export function whenOf(stored: WhenStored): When {
  return {
    startAt: toLocalInput(stored.startAt),
    period: stored.period ?? "",
    days: daysHere(stored.startAt, stored.days ?? []),
    endAt: toLocalInput(stored.endAt),
  };
}

/** What the server takes. Only for a value `whenProblem` has nothing against. */
export function storedWhen(when: When): WhenStored {
  return {
    startAt: toInstant(when.startAt),
    ...(when.period !== "" ? { period: when.period } : {}),
    // Sent when empty too: left out, the server would keep the days it has.
    ...(periodMinutes(when.period) === DAY ? { days: when.days } : {}),
    ...(when.period !== "" && when.endAt !== "" ? { endAt: toInstant(when.endAt) } : {}),
  };
}

export function repeatOf(when: When): Repeat {
  if (when.period === "") return "once";
  if (when.days.length > 0) return isWorkWeek(when.days) ? "workdays" : "weekly";
  const minutes = periodMinutes(when.period);
  return minutes === DAY ? "daily" : minutes === WEEK ? "weekly" : "every";
}

/** The days a weekly choice shows as pressed. */
export function daysOfWeek(when: When): ScheduleDay[] {
  if (when.days.length > 0) return when.days;
  const start = new Date(when.startAt);
  if (periodMinutes(when.period) === DAY) return [...WEEK_DAYS];
  return Number.isNaN(start.getTime()) ? [] : [dayOf(start)];
}

/** The first run at `time` on one of `days` (none: any), from `day` on and after `now`. */
function firstRun(time: string, days: readonly ScheduleDay[], day: string, now: Date): string {
  const at = new Date(`${day}T${time}`);
  while (at <= now || (days.length > 0 && !days.includes(dayOf(at)))) at.setDate(at.getDate() + 1);
  return `${localYmd(at)}T${time}`;
}

/**
 * A value whose repeat, days or time changed, with its start moved to the first run that fits. The
 * start is that run, never a day in the past: `from` (a day) holds it back further.
 */
export function withRepeat(
  when: When,
  change: { repeat: Repeat; time?: string; days?: readonly ScheduleDay[]; from?: string },
  now: Date,
): When {
  const { repeat } = change;
  const time = change.time ?? (when.startAt.slice(11) || "09:00");
  const today = localYmd(now);
  const from = change.from !== undefined && change.from > today ? change.from : today;
  const endAt = repeat === "once" ? "" : when.endAt;
  if (repeat === "once" || repeat === "every") {
    const startAt = firstRun(time, [], from, now);
    const period = repeat === "once" ? "" : repeatOf(when) === "every" ? when.period : "2h";
    return { startAt, period, days: [], endAt };
  }
  const days = inWeek(
    repeat === "daily" ? [] : repeat === "workdays" ? WORK_DAYS : (change.days ?? daysOfWeek(when)),
  );
  // One day a week is a period of its own, which every version reads; seven are every day.
  if (days.length === 1)
    return { startAt: firstRun(time, days, from, now), period: "7d", days: [], endAt };
  const kept = days.length === 7 ? [] : days;
  return { startAt: firstRun(time, kept, from, now), period: "1d", days: kept, endAt };
}

/**
 * The days a weekly choice starts with, coming from another repeat: chosen days stay (the work
 * week), anything else gives the one day of its next run. Every day is not seven chosen days.
 */
export function weeklyDaysFrom(when: When, now: Date): ScheduleDay[] {
  if (when.days.length > 0) return when.days;
  const start = new Date(when.startAt);
  return [dayOf(nextRun(when, now) ?? (Number.isNaN(start.getTime()) ? now : start))];
}

export type WhenProblem = "start" | "past" | "period" | "end";

/** What keeps a value from being saved: a missing or past start, an unreadable or short period, an end before the start. */
export function whenProblem(when: When, now: Date): WhenProblem | undefined {
  const start = new Date(when.startAt);
  if (Number.isNaN(start.getTime())) return "start";
  if (when.period === "") return start <= now ? "past" : undefined;
  if ((periodMinutes(when.period) ?? 0) < MIN_PERIOD) return "period";
  return when.endAt !== "" && when.endAt <= when.startAt ? "end" : undefined;
}

/** The next run after `now`; null when there is none, or the value can't run yet. */
export function nextRun(when: When, now: Date): Date | null {
  const at = new Date(when.startAt);
  if (Number.isNaN(at.getTime())) return null;
  const minutes = periodMinutes(when.period);
  if (when.period === "") return at > now ? at : null;
  if (minutes === null) return null;
  const step = minutes * 60_000;
  if (at <= now)
    at.setTime(at.getTime() + (Math.floor((now.getTime() - at.getTime()) / step) + 1) * step);
  if (when.days.length > 0) while (!when.days.includes(dayOf(at))) at.setTime(at.getTime() + step);
  return when.endAt !== "" && at > new Date(when.endAt) ? null : at;
}

/** 周一 / Monday: the short form in Chinese already carries the "week" character the sentence needs. */
export function weekdayName(day: ScheduleDay, locale: Locale, width?: "narrow" | "short"): string {
  return new Intl.DateTimeFormat(locale === "zh" ? "zh-CN" : "en-US", {
    weekday: width ?? (locale === "zh" ? "short" : "long"),
    // 4 January 2026 is a Sunday.
  }).format(new Date(2026, 0, 4 + FROM_SUNDAY.indexOf(day)));
}

/** An instant relative to today: "今天 10:00", "tomorrow 10:00 AM", else its date, with the year only when it differs from today's. */
export function describeInstant(iso: string, locale: Locale, now: Date): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const h = S.schedule.human;
  const time = clockTime(d, locale);
  const day = localYmd(d);
  if (day === localYmd(now)) return h.today(time);
  if (day === localYmd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)))
    return h.tomorrow(time);
  const monthDay = formatMonthDay(day, locale);
  return d.getFullYear() === now.getFullYear()
    ? h.onDate(monthDay, time)
    : h.onDateWithYear(d.getFullYear(), monthDay, time);
}

/**
 * How often, in everyday words: "每天 9:00", "每个工作日 9:00", "Every Monday at 9:00 AM", "Every 30
 * minutes"; a one-off task says when. Anchored on the NEXT run where the server named one, not on
 * `startAt`: the server steps in fixed milliseconds, so past a change of the clocks a daily task
 * runs an hour off its first time, and the words would contradict the next run beside them. A
 * period the grammar does not cover is shown as written.
 */
export function describeRepeat(
  stored: WhenStored & { nextFireAt?: string },
  locale: Locale,
  now: Date,
): string {
  const h = S.schedule.human;
  const { period } = stored;
  if (period === undefined) return h.once(describeInstant(stored.startAt, locale, now));
  const minutes = periodMinutes(period);
  const anchor = new Date(stored.nextFireAt ?? stored.startAt);
  if (minutes === null || Number.isNaN(anchor.getTime())) return period;
  const time = clockTime(anchor, locale);
  const days = daysHere(stored.startAt, stored.days ?? []);
  if (isWorkWeek(days)) return h.everyWorkday(time);
  if (days.length > 0)
    return h.everyWeek(h.weekdays(days.map((d) => weekdayName(d, locale))), time);
  if (minutes === WEEK) return h.everyWeek(weekdayName(dayOf(anchor), locale), time);
  if (minutes % DAY === 0)
    return minutes === DAY ? h.everyDay(time) : h.everyDays(minutes / DAY, time);
  return minutes % HOUR === 0 ? h.everyHours(minutes / HOUR) : h.everyMinutes(minutes);
}
