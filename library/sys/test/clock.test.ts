/**
 * Scenarios:
 * - Given `SystemClock` and `systemClock`, when `now()` is called, then both return a `Date` within the call's wall-clock bounds.
 * - Given `SysModule` and the default plugin export, when a host mounts the plugin, then it exposes `SysModule` and accepts a frozen `Clock` double structurally.
 */
import { describe, expect, it } from "vitest";
import sysPlugin, { Clock, SystemClock, systemClock, SysModule } from "../src/index.js";

describe("Clock / SystemClock / SysModule", () => {
  it("returns the current wall-clock Date from SystemClock and systemClock", () => {
    const before = Date.now();
    const now = new SystemClock().now();
    const shared = systemClock.now();
    const after = Date.now();
    expect(now).toBeInstanceOf(Date);
    expect(now.getTime()).toBeGreaterThanOrEqual(before);
    expect(now.getTime()).toBeLessThanOrEqual(after);
    expect(shared.getTime()).toBeGreaterThanOrEqual(before);
    expect(shared.getTime()).toBeLessThanOrEqual(after);
  });

  it("exports SysModule as the default plugin and accepts structural frozen Clock doubles", () => {
    const frozenAt = new Date("2026-01-02T03:04:05.000Z");
    const frozen: Clock = { now: () => frozenAt };
    expect(sysPlugin.modules).toEqual([SysModule]);
    expect(frozen.now()).toBe(frozenAt);
    expect(systemClock.now().getTime()).toBeGreaterThan(frozenAt.getTime());
  });
});
