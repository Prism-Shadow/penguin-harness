/**
 * A recorded run, step by step, for the RSI Loop section: what it came to at each of the five
 * steps, and the lines that say so. The figures are written by `scripts/record-evolution.ts`
 * from the run's own record.
 */

/** What a run came to at each step. Points are of 100. */
export interface RunSteps {
  /** From the person's message to the first result, ms. */
  readyMs: number;
  /** The first result's points; with `harder`, those on a harder task of the same kind. */
  score: number;
  /** The Agent was improved on a harder task, so score, rounds and retest are that task's. */
  harder?: true;
  rounds: number;
  /** The best round's points; null when none did better. */
  best: number | null;
  /** The last time a better result was tested again; null when there was none to test. */
  retest: {
    passed: boolean;
    /** What the fresh judges gave the first result, and the better one. */
    scores: readonly [before: number, after: number];
    /** A program's new tests: how many the better one gained and lost. */
    tests?: { of: number; won: number; lost: number };
  } | null;
  /** The points on another task, without and with what was learned; null when it was not tried. */
  other: readonly [before: number, after: number] | null;
  version: readonly [from: number, to: number];
}

/** A recording without its conversation. */
export interface RecordedLoop {
  model: string;
  /** When the run began, ISO. */
  recordedAt: string;
  durationMs: number;
  steps: RunSteps;
}

/** The words of a run's lines: `S.rsiLoop.run`. */
export interface RunWords {
  ready: (title: string, minutes: number) => string;
  score: (points: number) => string;
  harder: (points: number) => string;
  rounds: (count: number, best: number | null) => string;
  judges: (before: number, after: number) => string;
  tests: (of: number, won: number, lost: number) => string;
  other: (before: number, after: number) => string;
  refused: string;
  notReached: string;
  stays: (version: string) => string;
}

/** Whole minutes; a shorter time is one. */
export const minutesOf = (ms: number): number => Math.max(1, Math.round(ms / 60_000));

function retestLines({ retest, other }: RunSteps, words: RunWords): string[] {
  if (!retest) return [words.notReached];
  if (!retest.passed) return [words.refused];
  const { tests, scores } = retest;
  return [
    tests ? words.tests(tests.of, tests.won, tests.lost) : words.judges(...scores),
    ...(other ? [words.other(...other)] : []),
  ];
}

/** What stands beside each of the five steps, in their order. */
export function linesOf(steps: RunSteps, title: string, words: RunWords): string[][] {
  const [from, to] = steps.version;
  return [
    [words.ready(title, minutesOf(steps.readyMs))],
    [steps.harder ? words.harder(steps.score) : words.score(steps.score)],
    steps.rounds > 0 ? [words.rounds(steps.rounds, steps.best)] : [],
    retestLines(steps, words),
    [from === to ? words.stays(`v${from}`) : `v${from} → v${to}`],
  ];
}

/** The two ways out of the last step, and which of them a run took; nothing without a run. */
export interface LoopVersions {
  up: string;
  stay: string;
  took?: "up" | "stay";
}

/** What both drawings of the loop need. */
export interface LoopView {
  /** What the run came to at each step; none without a run. */
  lines: string[][] | undefined;
  versions: LoopVersions;
  /** How many steps the accent has reached. */
  reached: number;
}

/** Without a run the first version stands for any. */
export function versionsOf(
  version: RunSteps["version"] | undefined,
  words: Pick<RunWords, "stays">,
): LoopVersions {
  const [from, to] = version ?? [1, 2];
  return {
    up: `v${from} → v${to === from ? from + 1 : to}`,
    stay: words.stays(`v${from}`),
    ...(version ? { took: to === from ? ("stay" as const) : ("up" as const) } : {}),
  };
}
