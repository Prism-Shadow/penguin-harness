/**
 * A server install's staged bar (src/features/plugins/install-progress.ts).
 *
 * - The plan lists only the stages that will happen: an install here checks, fetches and starts;
 *   enabling a shipped plugin and an install on another machine only start; a package known to
 *   carry no server part does not start; Agents come last only where the reader chooses them.
 * - Through every order the server reports an install in, the bar never moves back, and it stops
 *   short of the Agents, who are still to be chosen.
 */
import { describe, expect, it } from "vitest";
import type { InstallStage } from "@prismshadow/penguin-web/internal";
import {
  furthest,
  installPlan,
  installReading,
  placeOf,
  serverPlace,
  type BarPlace,
  type DownloadProgress,
  type InstallStep,
} from "@prismshadow/penguin-library-plugin/web/install-progress";

type Report = { stage: InstallStage } | { progress: DownloadProgress };
const stage = (s: InstallStage): Report => ({ stage: s });
const bytes = (received: number, total: number | null): Report => ({
  progress: { received, total },
});

const CHECK = stage({ stage: "checking" });
const REGISTRY = stage({ stage: "installing", source: "registry" });
const CHANNEL = stage({ stage: "installing", source: "channel" });
const OFFLINE = stage({ stage: "installing", source: "offline" });
const LOADING = stage({ stage: "loading" });

/** Where the bar stands after each report of one attempt, in stages. */
function shares(plan: readonly InstallStep[], reports: readonly Report[]): number[] {
  let reached: BarPlace | null = null;
  return reports.map((report) => {
    const reading =
      "progress" in report
        ? installReading(null, report.progress)
        : installReading(report.stage, null);
    reached = furthest(reached, placeOf(plan, reading));
    const bar = serverPlace(plan, reached);
    return bar.current + (bar.value ?? 0);
  });
}

describe("the install plan", () => {
  it("lists only the stages that will happen", () => {
    expect(installPlan({ server: "install", agents: true })).toEqual([
      "check",
      "fetch",
      "start",
      "agents",
    ]);
    expect(installPlan({ server: "install", modules: false, agents: true })).toEqual([
      "check",
      "fetch",
      "agents",
    ]);
    expect(installPlan({ server: "install", remote: true, agents: false })).toEqual(["start"]);
    expect(installPlan({ server: "enable", agents: false })).toEqual(["start"]);
    expect(installPlan({ server: "none", agents: true })).toEqual(["agents"]);
  });
});

describe("the bar through an install", () => {
  const full = installPlan({ server: "install", agents: true });
  const orders: Record<string, Report[]> = {
    "from the registry": [CHECK, REGISTRY, LOADING],
    "from a release channel": [
      CHECK,
      REGISTRY,
      CHANNEL,
      bytes(0, 100),
      bytes(40, 100),
      bytes(100, 100),
      LOADING,
    ],
    "from the offline archive": [CHECK, REGISTRY, OFFLINE, LOADING],
    "a download of unknown size": [CHECK, REGISTRY, CHANNEL, bytes(10, null), bytes(90, null)],
    "a stale report after a later one": [CHECK, REGISTRY, bytes(60, 100), bytes(30, 100), CHECK],
  };
  it.each(Object.entries(orders))(
    "never moves back nor reaches the Agents: %s",
    (_name, reports) => {
      const seen = shares(full, reports);
      for (let i = 1; i < seen.length; i += 1) expect(seen[i]).toBeGreaterThanOrEqual(seen[i - 1]!);
      expect(Math.max(...seen)).toBeLessThan(full.indexOf("agents"));
    },
  );

  it("stands on the plan's own stage for a report the plan leaves out", () => {
    const enable = installPlan({ server: "enable", agents: true });
    expect(placeOf(enable, installReading({ stage: "checking" }, null)).current).toBe(0);
    expect(shares(enable, [LOADING])).toEqual([0]);
  });
});
