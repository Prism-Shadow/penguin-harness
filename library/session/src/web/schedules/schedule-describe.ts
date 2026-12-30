/** The line under a task's title: how often it runs, when next and when last. */
import type { ScheduleItem } from "@prismshadow/penguin-library-session/schedules";
import { S, describeInstant, describeRepeat, type Locale } from "@prismshadow/penguin-web/internal";

/** The fields the line reads; the rest of ScheduleItem does not change it. */
export type ScheduleLineInput = Pick<
  ScheduleItem,
  "status" | "period" | "days" | "startAt" | "nextFireAt" | "lastFiredAt"
>;

/**
 * What the line says, one by one: a narrow row breaks between them. The state is the row's own mark
 * and word; a one-off's next run is its start, said already.
 */
export function describeSchedule(
  item: ScheduleLineInput,
  locale: Locale,
  now: Date = new Date(),
): string[] {
  const facts = [describeRepeat(item, locale, now)];
  if (item.status === "active" && item.period !== undefined && item.nextFireAt !== undefined)
    facts.push(S.schedule.human.next(describeInstant(item.nextFireAt, locale, now)));
  if (item.lastFiredAt !== undefined)
    facts.push(S.agent.scheduleLastFired(describeInstant(item.lastFiredAt, locale, now)));
  return facts;
}
