/**
 * OPRO-style search: each round proposes candidates from the score history and the banked
 * lessons, evaluates them on the frozen benchmark, and lets the update gate move the tree
 * forward. Pure over the ports; a seed names the same trajectory.
 */
import type { CandidateTree } from "../candidate-tree.js";
import type { ExperienceBank } from "../experience-bank.js";
import type { EvaluatorPort, MutationPort, RolloutPort } from "../ports.js";
import { evaluate, sample, update } from "../primitives.js";
import { mulberry32 } from "../rng.js";
import type { Benchmark, GatePolicy, Metrics, Runtime } from "../types.js";
import type { AlgorithmReport, RoundReport } from "./report.js";

export interface OproOptions {
  tree: CandidateTree;
  bank: ExperienceBank;
  benchmark: Benchmark;
  mutation: MutationPort;
  rollout: RolloutPort;
  evaluator: EvaluatorPort;
  runtime: Runtime;
  rounds?: number;
  candidates_per_round?: number;
  runs_per_case?: number;
  concurrency?: number;
  seed?: number;
  gate_policy?: GatePolicy;
}

export async function oproSearch(options: OproOptions): Promise<AlgorithmReport> {
  const { runs_per_case: runs = 2 } = options;
  if (runs === null) throw new Error("runs_per_case must be an integer");
  const seed = options.seed ?? 1;
  const rng = mulberry32(seed);
  const draw = (): number => Math.floor(rng() * 4294967296);
  const history: Array<{ agent_state_version: string; metrics: Metrics | null }> = [];

  let best = options.tree.current();
  let bestEval = await evaluate({
    benchmark: options.benchmark,
    candidate: best,
    rollout: options.rollout,
    evaluator: options.evaluator,
    runs_per_case: runs,
    concurrency: options.concurrency,
  });
  options.tree.attachEvaluation(bestEval);
  history.push({ agent_state_version: best.agent_state_version, metrics: bestEval.metrics });
  const baseline = bestEval;

  const rounds: RoundReport[] = [];
  for (let round = 1; round <= (options.rounds ?? 3); round++) {
    const candidates = await sample({
      tree: options.tree,
      mutation: options.mutation,
      bank: options.bank,
      parent_version: best.version,
      count: options.candidates_per_round ?? 2,
      concurrency: options.concurrency,
      seed: draw(),
      round,
      history,
    });
    const entries: RoundReport["candidates"] = [];
    for (const candidate of candidates) {
      const evaluation = await evaluate({
        benchmark: options.benchmark,
        candidate,
        rollout: options.rollout,
        evaluator: options.evaluator,
        runs_per_case: runs,
        concurrency: options.concurrency,
      });
      options.tree.attachEvaluation(evaluation);
      history.push({
        agent_state_version: candidate.agent_state_version,
        metrics: evaluation.metrics,
      });
      const result = await update({
        tree: options.tree,
        benchmark: options.benchmark,
        baseline: bestEval,
        challenger: evaluation,
        runtime: options.runtime,
        gate_policy: options.gate_policy,
      });
      entries.push({
        version: candidate.version,
        evaluation,
        approved: result.approved,
        reasons: result.reasons,
      });
      if (result.approved) {
        best = candidate;
        bestEval = evaluation;
      }
    }
    rounds.push({ round, candidates: entries });
  }
  return {
    algorithm: "opro",
    seed,
    baseline,
    rounds,
    best_version: best.version,
    best_metrics: bestEval.metrics,
  };
}
