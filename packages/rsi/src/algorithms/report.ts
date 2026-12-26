/** What both algorithms return: the baseline they started from and what each round tried. */
import type { EvaluationRecord, Metrics } from "../types.js";

export interface RoundCandidateReport {
  version: number;
  evaluation: EvaluationRecord;
  approved: boolean;
  reasons: string[];
}

export interface RoundReport {
  round: number;
  candidates: RoundCandidateReport[];
  /** The lesson banked this round, for the Reflexion loop. */
  lesson?: string;
}

export interface AlgorithmReport {
  algorithm: "opro" | "reflexion";
  seed: number;
  baseline: EvaluationRecord;
  rounds: RoundReport[];
  best_version: number;
  best_metrics: Metrics | null;
}
