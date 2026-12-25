/**
 * When a task runs (src/lib/schedule-when.ts): what a choice in the form writes, how a stored task
 * opens again, the next run, and the sentence a list says. Instants are built from local parts, so
 * the cases hold in any timezone.
 */
import { afterEach, describe, expect, it } from "vitest";
import {
  describeInstant,
  describeRepeat,
  nextRun,
  periodMinutes,
  repeatOf,
  storedWhen,
  toInstant,
  whenOf,
  weeklyDaysFrom,
  whenProblem,
  withRepeat,
  type When,
} from "../src/lib/schedule-when";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";

afterEach(() => setActiveStrings(zh));

/** Wednesday 2 September 2026, 12:00. */
const NOW = new Date(2026, 8, 2, 12, 0);
const NONE: When = { startAt: "", period: "", days: [], endAt: "" };

describe("a choice", () => {
  it("starts a daily task at its next run: today while the time is ahead, else tomorrow", () => {
    expect(withRepeat(NONE, { repeat: "daily", time: "18:00" }, NOW)).toEqual({
      startAt: "2026-09-02T18:00",
      period: "1d",
      days: [],
      endAt: "",
    });
    expect(withRepeat(NONE, { repeat: "daily" }, NOW).startAt).toBe("2026-09-03T09:00");
  });

  it("keeps workdays off the weekend", () => {
    const friday = new Date(2026, 8, 4, 12, 0);
    const when = withRepeat(NONE, { repeat: "workdays" }, friday);
    expect(when.startAt).toBe("2026-09-07T09:00");
    expect(when.days).toEqual(["mon", "tue", "wed", "thu", "fri"]);
    expect(repeatOf(when)).toBe("workdays");
  });

  it("writes one day a week as seven days, several as days, and all of them as every day", () => {
    const weekly = (...days: When["days"]) => withRepeat(NONE, { repeat: "weekly", days }, NOW);
    expect(weekly("mon")).toMatchObject({ startAt: "2026-09-07T09:00", period: "7d", days: [] });
    expect(weekly("mon", "fri")).toMatchObject({
      startAt: "2026-09-04T09:00",
      period: "1d",
      days: ["mon", "fri"],
    });
    expect(weekly("mon", "tue", "wed", "thu", "fri", "sat", "sun")).toMatchObject({
      period: "1d",
      days: [],
    });
  });

  it("starts every week with the day of the next run, and keeps the work week", () => {
    // Wednesday noon: nine has passed, so a daily task runs next on Thursday, also one that began long ago.
    const daily = withRepeat(NONE, { repeat: "daily" }, NOW);
    expect(weeklyDaysFrom(daily, NOW)).toEqual(["thu"]);
    expect(weeklyDaysFrom({ ...daily, startAt: "2026-08-01T18:00" }, NOW)).toEqual(["wed"]);
    expect(weeklyDaysFrom({ ...NONE, startAt: "2026-09-05T09:00" }, NOW)).toEqual(["sat"]);
    expect(weeklyDaysFrom(withRepeat(NONE, { repeat: "workdays" }, NOW), NOW)).toHaveLength(5);
  });

  it("holds the start back to the day it was given, never to one that has passed", () => {
    const from = (day: string) => withRepeat(NONE, { repeat: "daily", from: day }, NOW).startAt;
    expect(from("2026-10-01")).toBe("2026-10-01T09:00");
    expect(from("2026-01-01")).toBe("2026-09-03T09:00");
  });

  it("drops the end with the repeat it belongs to", () => {
    const daily = { ...withRepeat(NONE, { repeat: "daily" }, NOW), endAt: "2026-10-01T23:59" };
    expect(withRepeat(daily, { repeat: "workdays" }, NOW).endAt).toBe("2026-10-01T23:59");
    expect(withRepeat(daily, { repeat: "once" }, NOW).endAt).toBe("");
  });
});

describe("a stored task", () => {
  it("opens as it was written and goes back unchanged, odd intervals included", () => {
    for (const period of ["36h", "10d", "90m"]) {
      const stored = { startAt: toInstant("2026-08-31T09:00"), period };
      expect(repeatOf(whenOf(stored))).toBe("every");
      expect(storedWhen(whenOf(stored))).toEqual(stored);
    }
    expect(repeatOf(whenOf({ startAt: toInstant("2026-08-31T09:00"), period: "24h" }))).toBe(
      "daily",
    );
    expect(repeatOf(whenOf({ startAt: toInstant("2026-08-31T09:00") }))).toBe("once");
  });

  it("shows days written at another offset as the reader's own", () => {
    // Monday 23:30 here, written by a clock one hour ahead: there it is Tuesday already.
    const monday = new Date(2026, 7, 31, 23, 30);
    const ahead = 60 - monday.getTimezoneOffset();
    const wall = new Date(monday.getTime() + ahead * 60_000).toISOString().slice(0, 19);
    const two = (n: number) => String(n).padStart(2, "0");
    const size = Math.abs(ahead);
    const startAt = `${wall}${ahead < 0 ? "-" : "+"}${two(Math.floor(size / 60))}:${two(size % 60)}`;
    const when = whenOf({ startAt, period: "1d", days: ["tue"] });
    expect(when).toMatchObject({ startAt: "2026-08-31T23:30", days: ["mon"] });
  });

  it("says what keeps it from being saved", () => {
    const at = "2026-09-03T09:00";
    expect(whenProblem(NONE, NOW)).toBe("start");
    expect(whenProblem({ ...NONE, startAt: "2026-09-01T09:00" }, NOW)).toBe("past");
    expect(whenProblem({ ...NONE, startAt: at, period: "h" }, NOW)).toBe("period");
    expect(whenProblem({ ...NONE, startAt: at, period: "4m" }, NOW)).toBe("period");
    expect(
      whenProblem({ ...NONE, startAt: at, period: "1d", endAt: "2026-09-02T23:59" }, NOW),
    ).toBe("end");
    expect(whenProblem({ ...NONE, startAt: at, period: "1d" }, NOW)).toBeUndefined();
  });
});

describe("the next run", () => {
  it("steps from a start that has passed, over the days it leaves out, up to its end", () => {
    const when: When = { startAt: "2026-08-03T09:00", period: "1d", days: ["mon"], endAt: "" };
    expect(nextRun(when, NOW)).toEqual(new Date(2026, 8, 7, 9, 0));
    expect(nextRun({ ...when, endAt: "2026-09-06T23:59" }, NOW)).toBeNull();
    expect(nextRun({ ...when, period: "2h", days: [] }, NOW)).toEqual(new Date(2026, 8, 2, 13, 0));
  });
});

describe("the sentence", () => {
  const says = (period: string | undefined, days?: When["days"], locale: "zh" | "en" = "zh") => {
    setActiveStrings(locale === "zh" ? zh : en);
    const line = describeRepeat(
      {
        startAt: toInstant("2026-08-31T09:00"),
        ...(period !== undefined ? { period } : {}),
        ...(days ? { days } : {}),
      },
      locale,
      NOW,
    );
    // English puts a narrow no-break space before AM.
    return line.replace("\u202f", " ");
  };
  it("folds a period into everyday words", () => {
    expect(says("1d")).toBe("每天 9:00");
    expect(says("7d")).toBe("每周一 9:00");
    expect(says("3d")).toBe("每 3 天 9:00");
    expect(says("6h")).toBe("每 6 小时");
    expect(says("1h")).toBe("每小时");
    expect(says("90m")).toBe("每 90 分钟");
    expect(says("fortnightly")).toBe("fortnightly");
    expect(says(undefined)).toBe("一次性 · 8月31日 9:00");
  });
  it("names the days a task is kept to", () => {
    expect(says("1d", ["mon", "tue", "wed", "thu", "fri"])).toBe("每个工作日 9:00");
    expect(says("1d", ["mon", "fri"])).toBe("每周一、周五 9:00");
    expect(says("1d", ["mon", "tue", "wed", "thu", "fri"], "en")).toBe("Every weekday at 9:00 AM");
    expect(says("1d", ["mon", "fri"], "en")).toBe("Every Monday and Friday at 9:00 AM");
  });
});

describe("periodMinutes", () => {
  it("reads the server's 30m / 12h / 7d grammar and nothing else", () => {
    expect(["30m", "12h", "7d", " 1d "].map(periodMinutes)).toEqual([30, 720, 10080, 1440]);
    expect(["0m", "1w", "daily"].map(periodMinutes)).toEqual([null, null, null]);
  });
});

describe("describeInstant", () => {
  it("names today and tomorrow, then dates, adding the year only when it differs", () => {
    const zhOf = (local: string) => describeInstant(toInstant(local), "zh", NOW);
    expect(zhOf("2026-09-02T08:00")).toBe("今天 8:00");
    expect(zhOf("2026-09-03T10:00")).toBe("明天 10:00");
    expect(zhOf("2026-09-05T10:00")).toBe("9月5日 10:00");
    expect(zhOf("2027-01-03T10:00")).toBe("2027 年 1月3日 10:00");
    expect(describeInstant("not a date", "zh", NOW)).toBe("not a date");
  });
});
