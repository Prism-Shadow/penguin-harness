/**
 * The days a CLI update leaves a task with (src/cli/schedule.ts): an update sends the whole file
 * again, so what isn't named has to be carried along. And the clock `--start-at now` is written on.
 */
import { afterEach, expect, it, vi } from "vitest";
import { nextDays, resolveStartAt } from "../src/cli/schedule.js";
import { nextSlotAfter, parseScheduleFile } from "../src/schedule-file.js";

afterEach(() => void vi.useRealTimers());

const stored = { period: "1d", days: ["mon", "fri"] };

it("keeps the days when an update names something else", () => {
  expect(nextDays({}, stored)).toEqual(["mon", "fri"]);
  expect(nextDays({ period: "1d" }, stored)).toEqual(["mon", "fri"]);
});

it("drops them with the daily period they belong to", () => {
  expect(nextDays({ period: "12h" }, stored)).toBeUndefined();
});

it("takes the days away for an empty list", () => {
  expect(nextDays({ days: "" }, stored)).toEqual([]);
});

it("takes the days as they are typed", () => {
  expect(nextDays({ days: "Mon, tue," }, stored)).toEqual(["mon", "tue"]);
});

it("starts now on this machine's clock, so its days are the days here", () => {
  // Friday, half past midnight and half past eleven at night: in UTC one of them is another day,
  // unless this machine's clock is UTC.
  for (const [hour, minute] of [
    [0, 30],
    [23, 30],
  ] as const) {
    const now = new Date(2026, 6, 17, hour, minute);
    vi.useFakeTimers({ now });
    const startAt = resolveStartAt("now");
    expect(new Date(startAt)).toEqual(now);
    const file = parseScheduleFile(
      "t",
      `prompt = "p"\nperiod = "1d"\nstart_at = "${startAt}"\ndays = ["fri"]\n`,
    );
    if (!file.ok) throw new Error(file.error);
    expect(nextSlotAfter(file.def, now.getTime() - 1)).toBe(now.getTime());
  }
});
