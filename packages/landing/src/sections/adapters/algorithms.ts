/**
 * The self-evolution algorithms that plug into the one RSI interface, and the order in which the
 * picture (algorithms-scene.tsx) shows it: the chip that is out goes in, works at once, and the
 * next one comes out. Every algorithm has its turn once.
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

/** Coprime with the number of algorithms, so stepping by it visits each once, never a neighbour. */
const STRIDE = 7;

/** Whose turn it is, as indexes into RSI_TOOLKITS. */
export const TURNS: readonly number[] = RSI_TOOLKITS.map(
  (_, i) => (3 + i * STRIDE) % RSI_TOOLKITS.length,
);

/** A turn's beats: the chip goes in, its signal runs to the interface, the next chip comes out. */
export const TURN_BEATS = ["plug", "run", "lift"] as const;
export type TurnBeat = (typeof TURN_BEATS)[number];

export interface Progress {
  turn: number;
  beat: TurnBeat;
}

/** Where it ends, and what a still picture shows: the last chip at work, one chip out. */
export const FINISHED: Progress = { turn: TURNS.length - 1, beat: "lift" };

export function nextProgress({ turn, beat }: Progress): Progress | null {
  const next = TURN_BEATS[TURN_BEATS.indexOf(beat) + 1];
  if (next) return { turn, beat: next };
  return turn + 1 < TURNS.length ? { turn: turn + 1, beat: TURN_BEATS[0] } : null;
}

/** The chip that is out of its socket; before the first turn (`null`) it is that turn's own. */
export function chipOut(at: Progress | null): number | null {
  if (at === null) return TURNS[0]!;
  return at.beat === "lift" ? TURNS[(at.turn + 1) % TURNS.length]! : null;
}

/** The chip whose signal has run to the interface. */
export function chipAtWork(at: Progress | null): number | null {
  return at === null || at.beat === "plug" ? null : TURNS[at.turn]!;
}
