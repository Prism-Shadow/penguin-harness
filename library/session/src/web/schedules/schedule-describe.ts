/**
 * The line under a task's title: how often it runs and when next, in the words every list uses
 * (lib/schedule-when.ts in packages/web).
 */
import type { ScheduleItem } from "@prismshadow/penguin-library-session/schedules";
import { S, describeInstant, describeRepeat, type Locale } from "@prismshadow/penguin-web/internal";

/** The fields the line reads; the rest of ScheduleItem does not change it. */
export type ScheduleLineInput = Pick<
  ScheduleItem,
  "status" | "period" | "days" | "startAt" | "nextFireAt"
>;

/**
 * The whole line. The state is the row's own mark and word, so the line does not say it again; an
 * armed repeating task ends with its next trigger — a one-off's next trigger IS its start time, so
 * it is not repeated.
 */
export function describeSchedule(
  item: ScheduleLineInput,
  locale: Locale,
  now: Date = new Date(),
): string {
  const summary = describeRepeat(item, locale, now);
  if (item.status === "active" && item.period !== undefined && item.nextFireAt !== undefined)
    return `${summary} · ${S.schedule.human.next(describeInstant(item.nextFireAt, locale, now))}`;
  return summary;
}
