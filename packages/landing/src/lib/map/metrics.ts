/**
 * The three numbers of a scenario: how each is read from a version, and how it is written. A
 * scenario of PenguinHarness is walked step by step, so its numbers are steps, dollars and seconds;
 * a scenario of another project says itself what it measures (`OwnWalk`).
 */
import type { Measure, Text, Walk } from "../../../../docs/map/src/types";
import type { MapWords } from "./words";

export const METRICS = ["quality", "cost", "speed"] as const;
export type Metric = (typeof METRICS)[number];

/** What a project measures as one of the three. */
export interface OwnMetric {
  /** A few words: "tests passed". */
  name: Text;
  /** After the number; `$` and the like before it. A change of a `%` is told in points. */
  unit: Text;
  better: "higher" | "lower";
}

/** A run has the numbers that were measured in it, and no others. */
export type OwnRun = Partial<Record<Metric, number>>;

export interface OwnMeasure {
  version: string;
  /** The day of the version, `YYYY-MM-DD`. */
  date: string;
  runs: OwnRun[];
}

export interface OwnWalk extends Pick<Walk, "needs" | "steps"> {
  cleanUp?: Text;
  metrics: Record<Metric, OwnMetric>;
  measured?: OwnMeasure[];
  /** How the numbers were measured. */
  how?: Text;
}

export interface Version {
  version: string;
  date: string;
  /** Of the version, and of each of its runs. */
  value: number;
  runs: readonly number[];
}

/** One of the three numbers of a scenario, over the versions that have it. */
export interface Numbers {
  title: string;
  means: string;
  /** Over the single runs. */
  column: string;
  /** Oldest first. */
  versions: readonly Version[];
  better: "higher" | "lower";
  /** A change is a number of points, not a part of the value before. */
  inPoints: boolean;
  /** The end of the scale, where there is one. */
  max?: number;
  write(value: number): string;
  /** What the table of all runs says of one: `at` in its version, both counted from 0. */
  cell(version: number, at: number): string;
}

/** Digits behind the point with which all of the values can be told apart. */
function digitsFor(values: readonly number[]): number {
  if (values.every(Number.isInteger)) return 0;
  const most = Math.max(...values.map(Math.abs));
  return most >= 100 ? 0 : most >= 10 ? 1 : most >= 0.1 ? 2 : most >= 0.01 ? 3 : 4;
}

const middle = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const [low, high] = [sorted[(sorted.length - 1) >> 1]!, sorted[sorted.length >> 1]!];
  return (low + high) / 2;
};

function ours(metric: Metric, measured: readonly Measure[], words: MapWords["scenarios"]): Numbers {
  const { title, means } = words.metrics[metric];
  const { steps, cost, time } = words.runs;
  const every = { title, means, better: "lower", inPoints: false } as const;
  const versions = (
    value: (measure: Measure) => number,
    run: (run: Measure["runs"][number], of: number) => number,
  ) =>
    measured.map((measure) => ({
      version: measure.version,
      date: measure.date,
      value: value(measure),
      runs: measure.runs.map((one) => run(one, measure.of)),
    }));
  if (metric === "quality")
    return {
      ...every,
      better: "higher",
      inPoints: true,
      column: steps,
      max: 100,
      versions: versions(
        ({ quality }) => quality * 100,
        (run, of) => (run.steps / of) * 100,
      ),
      write: (value) => `${Math.round(value)}%`,
      cell: (version, at) => `${measured[version]!.runs[at]!.steps}/${measured[version]!.of}`,
    };
  if (metric === "speed") {
    const write = (value: number) => words.seconds(Math.round(value).toLocaleString("en-US"));
    return {
      ...every,
      column: time,
      versions: versions(
        ({ seconds }) => seconds,
        ({ seconds }) => seconds,
      ),
      write,
      cell: (version, at) => write(measured[version]!.runs[at]!.seconds),
    };
  }
  const most = Math.max(...measured.map(({ usd }) => usd));
  const digits = most < 0.01 ? 4 : most < 0.1 ? 3 : 2;
  const write = (value: number) => (value === 0 ? "$0" : `$${value.toFixed(digits)}`);
  return {
    ...every,
    column: cost,
    versions: versions(
      ({ usd }) => usd,
      ({ usd }) => usd,
    ),
    write,
    cell: (version, at) => write(measured[version]!.runs[at]!.usd),
  };
}

function theirs(
  metric: Metric,
  { metrics, measured = [] }: OwnWalk,
  words: MapWords["scenarios"],
  locale: keyof Text,
): Numbers {
  const { name, unit, better } = metrics[metric];
  const versions = measured.flatMap(({ version, date, runs }) => {
    const values = runs.flatMap((run) => run[metric] ?? []);
    return values.length > 0 ? [{ version, date, value: middle(values), runs: values }] : [];
  });
  const digits = digitsFor(versions.flatMap(({ runs }) => runs));
  const [sign, after] = /^\p{Sc}$/u.test(unit[locale]) ? [unit[locale], ""] : ["", unit[locale]];
  const inPoints = after === "%";
  const write = (value: number) => {
    const number = value.toLocaleString("en-US", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
    return `${sign}${number}${inPoints || after === "" ? "" : " "}${after}`;
  };
  return {
    title: words.named(words.metrics[metric].title, name[locale]),
    means: words.better[better],
    column: name[locale],
    versions,
    better,
    inPoints,
    ...(inPoints && better === "higher" && { max: 100 }),
    write,
    cell(version, at) {
      const value = measured[version]!.runs[at]![metric];
      return value === undefined ? words.unmeasured : write(value);
    },
  };
}

export function numbersOf(
  metric: Metric,
  walk: Walk | OwnWalk,
  words: MapWords["scenarios"],
  locale: keyof Text,
): Numbers {
  return "metrics" in walk
    ? theirs(metric, walk, words, locale)
    : ours(metric, walk.measured ?? [], words);
}

export interface Change {
  /** "unclear": the amount lies inside the spread of the single runs. */
  is: "better" | "worse" | "unclear" | "same";
  /** Signed: in points, or as a part of the version before. */
  by: string;
}

/**
 * The newest version against the one before it. Runs of one version differ too, so a version is
 * better or worse only when all its runs lie on one side of all the runs before.
 */
export function changeOf(
  { versions, better, inPoints, write }: Numbers,
  points: (n: string) => string,
): Change | null {
  if (versions.length < 2) return null;
  const [before, now] = versions.slice(-2) as [Version, Version];
  // Points as the two values are written; there is no part of nothing.
  const amount = inPoints
    ? Math.round(now.value) - Math.round(before.value)
    : before.value === 0
      ? 0
      : Math.round((now.value / before.value - 1) * 100);
  if (amount === 0 || write(now.value) === write(before.value)) return { is: "same", by: "" };
  const size = `${amount > 0 ? "+" : "\u2212"}${Math.abs(amount)}`;
  const by = inPoints ? points(size) : `${size}%`;
  const apart =
    Math.min(...now.runs) > Math.max(...before.runs) ||
    Math.max(...now.runs) < Math.min(...before.runs);
  if (!apart) return { is: "unclear", by };
  return { is: amount > 0 === (better === "higher") ? "better" : "worse", by };
}
