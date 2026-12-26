/**
 * The four ports a host implements to run the primitives against a real harness. The split
 * is the rubric-isolation boundary: a MutationPort sees files, lessons and score history but
 * never a rubric; an EvaluatorPort owns the rubric and sees only a case's prompt and output;
 * a RolloutPort runs the candidate without grading it.
 */
import type { BenchmarkCase, EvaluationRecord, ExperienceEntry, Metrics } from "./types.js";

export interface MutationInput {
  parent: { agent_state_version: string; files: Record<string, string> };
  lessons: readonly ExperienceEntry[];
  history: ReadonlyArray<{ agent_state_version: string; metrics: Metrics | null }>;
  /** One draw from the algorithm's seeded stream, so a seed names the same proposals. */
  seed: number;
  round: number;
}

/** Proposes the next candidate's full file set. */
export interface MutationPort {
  propose(input: MutationInput): Promise<Record<string, string>>;
}

export interface RolloutInput {
  files: Record<string, string>;
  agent_state_version: string;
  case: BenchmarkCase;
  run_index: number;
}

export interface RolloutResult {
  output: string;
  cost_usd: number;
  duration_ms: number;
  tokens: { input: number; output: number };
  session_id?: string;
}

/** Runs one case once under a candidate's files and reports what the run cost. */
export interface RolloutPort {
  run(input: RolloutInput): Promise<RolloutResult>;
}

export interface JudgeInput {
  case_id: string;
  prompt: string;
  output: string;
  run_index: number;
}

/** Grades one output 0–100 against the rubric the port was built with. */
export interface EvaluatorPort {
  judge(input: JudgeInput): Promise<{ score: number }>;
}

export interface ReflectionInput {
  agent_state_version: string;
  evaluation: EvaluationRecord;
  lessons: readonly ExperienceEntry[];
  seed: number;
  round: number;
}

/** Turns an evaluation into one lesson sentence for the bank. */
export interface ReflectorPort {
  reflect(input: ReflectionInput): Promise<string>;
}
