/** The three numbers of a scenario: how each is read from a version, and how it is written. */
import type { Measure } from "../../../../docs/map/src/types";

export const METRICS = ["quality", "cost", "speed"] as const;
export type Metric = (typeof METRICS)[number];

export function valueOf(metric: Metric, measure: Measure): number {
  if (metric === "quality") return measure.quality * 100;
  return metric === "cost" ? measure.usd : measure.seconds;
}

/** Writes a metric's values, all of them to the same number of digits. */
export function writerOf(
  metric: Metric,
  measured: readonly Measure[],
  seconds: (n: string) => string,
): (value: number) => string {
  if (metric === "quality") return (value) => `${Math.round(value)}%`;
  if (metric === "speed") return (value) => seconds(Math.round(value).toLocaleString("en-US"));
  const digits = Math.max(...measured.map(({ usd }) => usd)) < 0.1 ? 3 : 2;
  return (value) => (value === 0 ? "$0" : `$${value.toFixed(digits)}`);
}

export interface Change {
  is: "better" | "worse" | "same";
  /** Signed and written like the values; empty for "same". */
  by: string;
}

/** Every run of a version, read like the version's own value. */
const runsOf = (metric: Metric, { of, runs }: Measure): number[] =>
  runs.map((run) =>
    metric === "quality" ? (run.steps / of) * 100 : metric === "cost" ? run.usd : run.seconds,
  );

/**
 * The newest version against the one before it. Runs of one version differ too, so a version is
 * better or worse only when all its runs lie on one side of all the runs before.
 */
export function changeOf(
  metric: Metric,
  measured: readonly Measure[],
  write: (value: number) => string,
): Change | null {
  if (measured.length < 2) return null;
  const [before, now] = measured.slice(-2) as [Measure, Measure];
  const [then, newest] = [runsOf(metric, before), runsOf(metric, now)];
  const up = Math.min(...newest) > Math.max(...then);
  const down = Math.max(...newest) < Math.min(...then);
  const by = valueOf(metric, now) - valueOf(metric, before);
  if ((!up && !down) || write(valueOf(metric, now)) === write(valueOf(metric, before)))
    return { is: "same", by: "" };
  return {
    is: up === (metric === "quality") ? "better" : "worse",
    by: `${up ? "+" : "\u2212"}${write(Math.abs(by))}`,
  };
}
