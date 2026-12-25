/**
 * Pure functions for schedule file parsing and trigger-time computation.
 */
import { describe, expect, it } from "vitest";
import {
  latestSlotAt,
  nextSlotAfter,
  parsePeriod,
  parseScheduleFile,
  savedDays,
  slotInWindow,
} from "../src/schedule-file.js";

const BASE = `prompt = "Write the daily report"\nenabled = true\nstart_at = "2026-07-16T09:00:00Z"\n`;

function defOf(raw: string) {
  const r = parseScheduleFile("daily-report", raw);
  if (!r.ok) throw new Error(r.error);
  return r.def;
}

describe("parsePeriod", () => {
  it("parses m/h/d fixed intervals", () => {
    expect(parsePeriod("30m")).toBe(30 * 60_000);
    expect(parsePeriod("12h")).toBe(12 * 3_600_000);
    expect(parsePeriod("7d")).toBe(7 * 86_400_000);
  });
  it("returns null for invalid shapes", () => {
    for (const bad of ["", "5", "m30", "1.5h", "-1d", "10s", "1w"]) {
      expect(parsePeriod(bad)).toBeNull();
    }
  });
});

describe("parseScheduleFile", () => {
  it("parses every field and preserves instant text verbatim", () => {
    const def = defOf(
      `${BASE}period = "30m"\nend_at = "2026-07-17T09:00:00Z"\nsession_id = "session-x"\n`,
    );
    expect(def).toMatchObject({
      name: "daily-report",
      prompt: "Write the daily report",
      enabled: true,
      startAt: "2026-07-16T09:00:00Z",
      period: "30m",
      periodMs: 30 * 60_000,
      endAt: "2026-07-17T09:00:00Z",
      sessionId: "session-x",
    });
  });

  it("keeps a complete model reference pair", () => {
    const def = defOf(`${BASE}provider = "custom"\nmodel_id = "m1"\n`);
    expect(def).toMatchObject({ provider: "custom", modelId: "m1" });
  });

  it("enabled defaults to off; omitting period means one-shot", () => {
    const def = defOf(`prompt = "p"\nstart_at = "2026-07-16T09:00:00Z"\n`);
    expect(def.enabled).toBe(false);
    expect(def.periodMs).toBeUndefined();
  });

  it("rejects each class of invalid file", () => {
    const cases: Array<[string, string]> = [
      ["not toml ===", "TOML"],
      [`enabled = true\nstart_at = "2026-07-16T09:00:00Z"\n`, "prompt"],
      [`prompt = "p"\nenabled = "yes"\nstart_at = "2026-07-16T09:00:00Z"\n`, "enabled"],
      [`prompt = "p"\nstart_at = "someday"\n`, "start_at"],
      [`${BASE}period = "4m"\n`, "below the 5m minimum"],
      [`${BASE}period = "10s"\n`, "period"],
      [`${BASE}end_at = "2026-07-16T08:00:00Z"\n`, "end_at"],
      [`${BASE}session_id = "s"\nworkspace = "/tmp/w"\n`, "new-Session mode"],
      [`${BASE}session_id = "s"\nmodel_id = "m1"\n`, "new-Session mode"],
      [`${BASE}model_id = ""\n`, "model_id"],
      // A model reference is always a pair: half of one is invalid in either direction
      // (model_id alone is what a file written before this rule looks like).
      [`${BASE}model_id = "m1"\n`, "given together"],
      [`${BASE}provider = "custom"\n`, "given together"],
      [`${BASE}days = ["mon"]\n`, "1d"],
      [`${BASE}period = "7d"\ndays = ["mon"]\n`, "1d"],
      [`${BASE}period = "1d"\ndays = []\n`, "list"],
      [`${BASE}period = "1d"\ndays = ["monday"]\n`, "days may only hold"],
    ];
    for (const [raw, hint] of cases) {
      const r = parseScheduleFile("x", raw);
      expect(r.ok, raw).toBe(false);
      if (!r.ok) expect(r.error).toContain(hint);
    }
  });
});

describe("latestSlotAt / slotInWindow", () => {
  const start = Date.parse("2026-07-16T09:00:00Z");
  it("a one-shot task's only slot is start_at itself", () => {
    const def = defOf(BASE);
    expect(latestSlotAt(def, start - 1)).toBeNull();
    expect(latestSlotAt(def, start)).toBe(start);
    expect(latestSlotAt(def, start + 999_999)).toBe(start);
  });
  it("a periodic task steps from start_at by period", () => {
    const def = defOf(`${BASE}period = "30m"\n`);
    expect(latestSlotAt(def, start - 1)).toBeNull();
    expect(latestSlotAt(def, start)).toBe(start);
    expect(latestSlotAt(def, start + 29 * 60_000)).toBe(start);
    expect(latestSlotAt(def, start + 61 * 60_000)).toBe(start + 60 * 60_000);
  });
  it("nextSlotAfter: next slot strictly after now; none after a one-shot fires or past end_at", () => {
    const oneShot = defOf(BASE);
    expect(nextSlotAfter(oneShot, start - 1)).toBe(start);
    expect(nextSlotAfter(oneShot, start)).toBeNull();
    const periodic = defOf(`${BASE}period = "30m"\nend_at = "2026-07-16T10:00:00Z"\n`);
    expect(nextSlotAfter(periodic, start - 1)).toBe(start);
    expect(nextSlotAfter(periodic, start)).toBe(start + 30 * 60_000);
    expect(nextSlotAfter(periodic, start + 45 * 60_000)).toBe(start + 60 * 60_000);
    expect(nextSlotAfter(periodic, start + 60 * 60_000)).toBeNull(); // next slot passes end_at
  });

  // 16 July 2026 is a Thursday. At 07:00 in Shanghai it is still the day before in UTC.
  const DAILY = `prompt = "p"\nenabled = true\nperiod = "1d"\nstart_at = "2026-07-16T07:00:00+08:00"\n`;
  const at = (day: number) => Date.parse(`2026-07-${day}T07:00:00+08:00`);

  it("keeps a daily task to its days, counted where its start is written", () => {
    const def = defOf(`${DAILY}days = ["fri", "mon"]\n`);
    expect(def.days).toEqual(["mon", "fri"]);
    expect(nextSlotAfter(def, at(16) - 1)).toBe(at(17));
    expect(nextSlotAfter(def, at(17))).toBe(at(20));
    expect(latestSlotAt(def, at(19))).toBe(at(17));
    expect(latestSlotAt(def, at(20))).toBe(at(20));
  });

  it("has nothing due before the first of its days, and none past end_at", () => {
    const def = defOf(`${DAILY}days = ["mon"]\nend_at = "2026-07-21T00:00:00+08:00"\n`);
    expect(latestSlotAt(def, at(18))).toBeNull();
    expect(nextSlotAfter(def, at(18))).toBe(at(20));
    expect(nextSlotAfter(def, at(20))).toBeNull();
  });

  it("reads the offset of a start written as a TOML date", () => {
    const def = defOf(
      `prompt = "p"\nperiod = "1d"\nstart_at = 2026-07-16T07:00:00+08:00\ndays = ["fri"]\n`,
    );
    expect(nextSlotAfter(def, at(16))).toBe(at(17));
  });

  it("counts the days in UTC where a TOML date or a bare date was read as UTC", () => {
    for (const start of ["2026-07-16T20:00:00", '"2026-07-16"']) {
      const def = defOf(`prompt = "p"\nperiod = "1d"\nstart_at = ${start}\ndays = ["fri"]\n`);
      const next = new Date(nextSlotAfter(def, def.startAtMs)!);
      expect([next.getUTCDay(), next.getUTCDate()]).toEqual([5, 17]);
      expect(Date.parse(def.startAt)).toBe(def.startAtMs);
    }
  });

  it("keeps the days when a save leaves them out, with the clock they are counted at", () => {
    const stored = defOf(`${DAILY}days = ["mon", "fri"]\n`);
    // The same seven o'clock, as a page that doesn't know days writes it: a day earlier in UTC.
    const sent = { startAt: "2026-07-15T23:00:00.000Z", period: "1d" };
    expect(savedDays(sent, stored)).toEqual({
      startAt: "2026-07-16T07:00:00+08:00",
      period: "1d",
      days: ["mon", "fri"],
    });
    // Taken away by an empty list, and gone with the daily period.
    expect(savedDays({ ...sent, days: [] }, stored)).toEqual(sent);
    expect(savedDays({ ...sent, period: "12h" }, stored)).toEqual({ ...sent, period: "12h" });
    expect(savedDays(sent, undefined)).toEqual(sent);
  });

  it("counts the days on this machine's clock where the start names no offset", () => {
    // Half past midnight and half past eleven: whatever the machine's zone, one of the two is
    // another day in UTC (unless the zone is UTC itself).
    for (const time of ["00:30", "23:30"]) {
      const def = defOf(
        `prompt = "p"\nperiod = "1d"\nstart_at = "2026-07-16T${time}:00"\ndays = ["fri"]\n`,
      );
      const next = new Date(nextSlotAfter(def, def.startAtMs)!);
      expect([next.getDay(), next.getDate()]).toEqual([5, 17]);
    }
  });

  it("end_at window check", () => {
    const def = defOf(`${BASE}period = "30m"\nend_at = "2026-07-16T10:00:00Z"\n`);
    expect(slotInWindow(def, start)).toBe(true);
    expect(slotInWindow(def, Date.parse("2026-07-16T10:00:00Z"))).toBe(true);
    expect(slotInWindow(def, Date.parse("2026-07-16T10:30:00Z"))).toBe(false);
  });
});
