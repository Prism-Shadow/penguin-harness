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
  /** Signed and written like the values; empty when they are written alike. */
  by: string;
}

/** The newest version against the one before it, as far as `write` tells them apart. */
export function changeOf(
  metric: Metric,
  measured: readonly Measure[],
  write: (value: number) => string,
): Change | null {
  if (measured.length < 2) return null;
  const [before, now] = measured.slice(-2).map((measure) => valueOf(metric, measure)) as [
    number,
    number,
  ];
  if (write(before) === write(now)) return { is: "same", by: "" };
  const up = now > before;
  return {
    is: up === (metric === "quality") ? "better" : "worse",
    by: `${up ? "+" : "\u2212"}${write(Math.abs(now - before))}`,
  };
}
