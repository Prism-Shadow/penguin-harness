import { describe, expect, it } from "vitest";
import {
  UNLIMITED_BUDGET,
  formatGoalDuration,
  goalOnLoad,
  isGoalLive,
  parseBudgetInput,
  parseTimeLimitInput,
  showsGoal,
} from "@prismshadow/penguin-library-session/web/chat/goal-use";
import type { GoalBannerState } from "@prismshadow/penguin-library-session/web/chat/goal-use";
import type { ChatItem } from "@prismshadow/penguin-web/internal";
import { buildScheduledMessage } from "@prismshadow/amsp/markers";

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
  const STARTED = "2026-12-22T10:00:00.000Z";
  const ENDED = "2026-12-22T11:00:00.000Z";
  const at = (iso: string) => Date.parse(iso);
  const goal = (status: GoalBannerState["status"], endedAt: string | null): GoalBannerState => ({
    objective: "improve accuracy",
    status,
    budget: -1,
    used: 0,
    rounds: 1,
    persistent: { startedAt: STARTED, deadline: null, endedAt, wrapUp: null, awaiting: [] },
  });
  const said = (iso: string, fields: { text?: string; sender?: "harness" } = {}): ChatItem => ({
    kind: "user_text",
    id: 1,
    text: "hello",
    atMs: at(iso),
    ...fields,
  });

  it("a goal at rest is still live; an ended one is not", () => {
    expect(isGoalLive(goal("resting", null))).toBe(true);
    expect(isGoalLive(goal("active", null))).toBe(true);
    expect(isGoalLive(goal("cancelled", ENDED))).toBe(false);
    expect(isGoalLive(goal("time_limited", ENDED))).toBe(false);
  });

  it("a page that loads after the goal ended still shows how, and an ordinary goal's end it does not", () => {
    const ended = goal("time_limited", ENDED);
    expect(goalOnLoad(null, ended, false)).toBe(ended);
    const { persistent: _, ...ordinary } = goal("complete", null);
    expect(goalOnLoad(null, ordinary, false)).toBeNull();
  });

  it("a reconnect takes the server's answer for what the page missed, but not over a newer event", () => {
    const shown = goal("resting", null);
    const missed = goal("aborted", null);
    expect(goalOnLoad(shown, missed, false)).toBe(missed);
    expect(goalOnLoad(shown, missed, true)).toBe(shown);
  });

  it("the ending stands until the person writes again, or until all that is loaded came after it", () => {
    const ended = goal("complete", ENDED);
    const before = said("2026-12-22T10:30:00.000Z");
    const after = "2026-12-22T11:05:00.000Z";
    const scheduled = buildScheduledMessage("nightly", after, "check the logs");
    expect(showsGoal(ended, [])).toBe(true);
    expect(showsGoal(ended, [before])).toBe(true);
    expect(showsGoal(ended, [before, said(after, { sender: "harness" })])).toBe(true);
    expect(showsGoal(ended, [before, said(after, { text: scheduled })])).toBe(true);
    expect(showsGoal(ended, [before, said(after)])).toBe(false);
    expect(showsGoal(ended, [said(after, { sender: "harness" })])).toBe(false);
    expect(showsGoal(goal("resting", null), [said(after)])).toBe(true);
  });

  it("elapsed time reads in seconds, minutes, then hours and minutes", () => {
    expect(formatGoalDuration(45_000)).toBe("45s");
    expect(formatGoalDuration(12 * 60_000 + 5_000)).toBe("12m");
    expect(formatGoalDuration(65 * 60_000)).toBe("1h 05m");
  });
});
