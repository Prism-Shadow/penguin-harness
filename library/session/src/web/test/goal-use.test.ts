import { describe, expect, it } from "vitest";
import {
  UNLIMITED_BUDGET,
  formatGoalDuration,
  isGoalLive,
  parseBudgetInput,
  parseTimeLimitInput,
} from "@prismshadow/penguin-library-session/web/chat/goal-use";

describe("parseBudgetInput", () => {
  it("treats empty input as unlimited and parses k/m suffixes", () => {
    expect(parseBudgetInput("")).toBe(UNLIMITED_BUDGET);
    expect(parseBudgetInput("   ")).toBe(UNLIMITED_BUDGET);
    expect(parseBudgetInput("500k")).toBe(500_000);
    expect(parseBudgetInput("1.5M")).toBe(1_500_000);
    expect(parseBudgetInput("123456")).toBe(123456);
  });

  it("rejects malformed and non-positive values", () => {
    expect(parseBudgetInput("0")).toBeNull();
    expect(parseBudgetInput("-5")).toBeNull();
    expect(parseBudgetInput("banana")).toBeNull();
    expect(parseBudgetInput("5g")).toBeNull();
  });
});

describe("parseTimeLimitInput", () => {
  it("treats empty input as no limit and reads hours and minutes as seconds", () => {
    expect(parseTimeLimitInput("")).toBeNull();
    expect(parseTimeLimitInput("2h")).toBe(7200);
    expect(parseTimeLimitInput("45m")).toBe(2700);
    expect(parseTimeLimitInput("1h30m")).toBe(5400);
    expect(parseTimeLimitInput("1.5h")).toBe(5400);
    expect(parseTimeLimitInput("90")).toBe(5400);
  });

  it("rejects malformed and zero limits, so the goal cannot be sent with them", () => {
    expect(parseTimeLimitInput("0")).toBeUndefined();
    expect(parseTimeLimitInput("0h")).toBeUndefined();
    expect(parseTimeLimitInput("soon")).toBeUndefined();
    expect(parseTimeLimitInput("2d")).toBeUndefined();
  });
});

describe("a persistent goal on the goal line", () => {
  it("a goal at rest is still live; an ended one is not", () => {
    const goal = { objective: "o", budget: -1, used: 0, rounds: 1 };
    expect(isGoalLive({ ...goal, status: "resting" })).toBe(true);
    expect(isGoalLive({ ...goal, status: "active" })).toBe(true);
    expect(isGoalLive({ ...goal, status: "cancelled" })).toBe(false);
    expect(isGoalLive({ ...goal, status: "time_limited" })).toBe(false);
  });

  it("elapsed time reads in seconds, minutes, then hours and minutes", () => {
    expect(formatGoalDuration(45_000)).toBe("45s");
    expect(formatGoalDuration(12 * 60_000 + 5_000)).toBe("12m");
    expect(formatGoalDuration(65 * 60_000)).toBe("1h 05m");
  });
});
