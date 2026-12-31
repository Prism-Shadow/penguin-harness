/**
 * The self-evolution algorithms that plug into the one RSI interface, and the order in which the
 * picture (algorithms-scene.tsx) plugs them in: in each round one algorithm serves one app, whose
 * version goes up. Every algorithm has its turn once, and every app is served by two of them.
 */

/** Where an algorithm was published; the arXiv id only leads to it. */
export interface Paper {
  arxiv: string;
  /** The conference that accepted it, by its own list, and the year; "arXiv" while none has. */
  venue: string;
}

/** The RSI toolkits, in display order; the harness's own loop has no paper. */
export const RSI_TOOLKITS: readonly { name: string; paper: Paper | null }[] = [
  { name: "Default", paper: null },
  { name: "OPRO", paper: { arxiv: "2309.03409", venue: "ICLR 2024" } },
  { name: "APE", paper: { arxiv: "2211.01910", venue: "ICLR 2023" } },
  { name: "ACE", paper: { arxiv: "2510.04618", venue: "ICLR 2026" } },
  { name: "AWM", paper: { arxiv: "2409.07429", venue: "ICML 2025" } },
  { name: "SkillAdam", paper: { arxiv: "2609.08944", venue: "arXiv 2026" } },
  { name: "SkillOpt", paper: { arxiv: "2605.23904", venue: "NeurIPS 2026" } },
  { name: "OpenSkill", paper: { arxiv: "2606.06741", venue: "EMNLP 2026" } },
  { name: "TRACE", paper: { arxiv: "2608.22793", venue: "arXiv 2026" } },
  { name: "RRSI", paper: { arxiv: "2609.24972", venue: "arXiv 2026" } },
];

export const EVOLVING_APPS = ["refund", "contract", "data", "report", "code"] as const;
export type EvolvingApp = (typeof EVOLVING_APPS)[number];

/** Coprime with the number of algorithms, so stepping by it visits each once, never a neighbour. */
const STRIDE = 3;

export interface Round {
  /** Indexes into RSI_TOOLKITS and EVOLVING_APPS. */
  algorithm: number;
  app: number;
}

export const ROUNDS: readonly Round[] = RSI_TOOLKITS.map((_, i) => ({
  algorithm: (2 + i * STRIDE) % RSI_TOOLKITS.length,
  app: (i * 2) % EVOLVING_APPS.length,
}));

/** A round's beats: the algorithm plugs in, its work runs to the app, the app is a version up. */
export const ROUND_BEATS = ["plug", "run", "better"] as const;
export type RoundBeat = (typeof ROUND_BEATS)[number];

export interface Progress {
  round: number;
  beat: RoundBeat;
}

/** Where it ends, and what a still picture shows: the last algorithm in place, every app grown. */
export const FINISHED: Progress = { round: ROUNDS.length - 1, beat: "better" };

export function nextProgress({ round, beat }: Progress): Progress | null {
  const next = ROUND_BEATS[ROUND_BEATS.indexOf(beat) + 1];
  if (next) return { round, beat: next };
  return round + 1 < ROUNDS.length ? { round: round + 1, beat: ROUND_BEATS[0] } : null;
}

/** An app's version: 1, and one more for every round it has come out of; before any, `null`. */
export function versionOf(app: number, at: Progress | null): number {
  if (at === null) return 1;
  const done = at.beat === "better" ? at.round + 1 : at.round;
  return 1 + ROUNDS.slice(0, done).filter((round) => round.app === app).length;
}
