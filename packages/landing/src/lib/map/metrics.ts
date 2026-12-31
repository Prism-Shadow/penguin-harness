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
  const most = Math.max(...measured.map(({ usd }) => usd));
  const digits = most < 0.01 ? 4 : most < 0.1 ? 3 : 2;
  return (value) => (value === 0 ? "$0" : `$${value.toFixed(digits)}`);
}

export interface Change {
  /** "unclear": the amount lies inside the spread of the single runs. */
  is: "better" | "worse" | "unclear" | "same";
  /** Signed: quality in percentage points, the others as a part of the version before. */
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
  points: (n: string) => string,
): Change | null {
  if (measured.length < 2) return null;
  const [before, now] = measured.slice(-2) as [Measure, Measure];
  const [was, is] = [valueOf(metric, before), valueOf(metric, now)];
  // Points as the two values are written; there is no part of nothing.
  const amount =
    metric === "quality"
      ? Math.round(is) - Math.round(was)
      : was === 0
        ? 0
        : Math.round((is / was - 1) * 100);
  if (amount === 0 || write(is) === write(was)) return { is: "same", by: "" };
  const size = `${amount > 0 ? "+" : "\u2212"}${Math.abs(amount)}`;
  const by = metric === "quality" ? points(size) : `${size}%`;
  const [then, newest] = [runsOf(metric, before), runsOf(metric, now)];
  const apart = Math.min(...newest) > Math.max(...then) || Math.max(...newest) < Math.min(...then);
  if (!apart) return { is: "unclear", by };
  return { is: amount > 0 === (metric === "quality") ? "better" : "worse", by };
}
