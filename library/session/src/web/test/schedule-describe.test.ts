/**
 * The line under a scheduled task's title (library/session/src/web/schedules/schedule-describe.ts):
 * how often it runs, then the next run of an armed repeating task and the last run. The words themselves are
 * packages/web's schedule-when.test.ts.
 */
import { expect, it } from "vitest";
import { describeSchedule } from "@prismshadow/penguin-library-session/web/schedules/schedule-describe";

/** Wednesday 2 September 2026, 12:00. */
const NOW = new Date(2026, 8, 2, 12, 0);
/** A day of September 2026 at an hour, on this clock. */
const at = (day: number, hour: number) => new Date(2026, 8, day, hour).toISOString();
const daily = { status: "active" as const, period: "1d", startAt: at(1, 8) };

it("ends with the next run of a repeating task", () => {
  expect(describeSchedule({ ...daily, nextFireAt: at(3, 8) }, "zh", NOW)).toEqual([
    "每天 8:00",
    "下次 明天 8:00",
  ]);
});

it("takes the time from the next run, so the line cannot contradict itself", () => {
  // The server steps in fixed milliseconds: past a change of the clocks the hour is another one.
  expect(describeSchedule({ ...daily, nextFireAt: at(3, 9) }, "zh", NOW)).toEqual([
    "每天 9:00",
    "下次 明天 9:00",
  ]);
});

it("says a one-off's time once", () => {
  const once = { status: "active" as const, startAt: at(3, 10), nextFireAt: at(3, 10) };
  expect(describeSchedule(once, "zh", NOW)).toEqual(["一次性 · 明天 10:00"]);
});

it("leaves the next run out of a task that is off; its state is the row's own word", () => {
  expect(
    describeSchedule({ ...daily, status: "disabled", nextFireAt: at(3, 8) }, "zh", NOW),
  ).toEqual(["每天 8:00"]);
  expect(describeSchedule({ ...daily, status: "expired" }, "zh", NOW)).toEqual(["每天 8:00"]);
});

it("says when a task last ran, also one that is off", () => {
  const ran = { ...daily, status: "disabled" as const, lastFiredAt: at(2, 8) };
  expect(describeSchedule(ran, "zh", NOW)).toEqual(["每天 8:00", "上次运行 今天 8:00"]);
});
