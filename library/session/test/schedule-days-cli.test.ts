/**
 * The days a CLI update leaves a task with (src/cli/schedule.ts): an update sends the whole file
 * again, so what isn't named has to be carried along.
 */
import { expect, it } from "vitest";
import { nextDays } from "../src/cli/schedule.js";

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
