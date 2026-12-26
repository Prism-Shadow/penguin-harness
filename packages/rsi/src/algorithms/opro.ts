/**
 * OPRO-style search: each round proposes candidates from the score history and the banked
 * lessons, evaluates them on the frozen benchmark, and lets the update gate move the tree
 * forward. Pure over the ports; a seed names the same trajectory.
 */
import type { CandidateTree } from "../candidate-tree.js";
import { copyMetrics } from "../copy.js";
import type { ExperienceBank } from "../experience-bank.js";
import type { EvaluatorPort, MutationPort, RolloutPort } from "../ports.js";
import { DEFAULT_CONCURRENCY, evaluate, sample, update } from "../primitives.js";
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
  const {
    runs_per_case: runs = 2,
    rounds: totalRounds = 3,
    candidates_per_round: candidatesPerRound = 2,
    concurrency = DEFAULT_CONCURRENCY,
    seed = 1,
    gate_policy: gatePolicy = "score_strict",
  } = options;
  if (typeof runs !== "number" || !Number.isInteger(runs)) {
    throw new Error("runs_per_case must be an integer");
  }
  if (typeof totalRounds !== "number" || !Number.isInteger(totalRounds) || totalRounds < 0) {
    throw new Error("rounds must be a non-negative integer");
  }
  if (
    typeof candidatesPerRound !== "number" ||
    !Number.isInteger(candidatesPerRound) ||
    candidatesPerRound < 1
  ) {
    throw new Error("candidates_per_round must be a positive integer");
  }
  if (typeof concurrency !== "number" || !Number.isInteger(concurrency) || concurrency < 1) {
    throw new Error("concurrency must be a positive integer");
  }
  if (gatePolicy !== "score_strict" && gatePolicy !== "pareto") {
    throw new Error("gate_policy must be 'score_strict' or 'pareto'");
  }
  const rng = mulberry32(seed);
  const draw = (): number => Math.floor(rng() * 4294967296);
  const benchmark = structuredClone(options.benchmark);
  const runtime = structuredClone(options.runtime);
  const history: Array<{ agent_state_version: string; metrics: Metrics | null }> = [];

  let best = options.tree.current();
  let bestEval = await evaluate({
    benchmark,
    candidate: best,
    rollout: options.rollout,
    evaluator: options.evaluator,
    runs_per_case: runs,
    concurrency,
  });
  options.tree.attachEvaluation(bestEval);
  history.push({ agent_state_version: best.agent_state_version, metrics: bestEval.metrics });
  const baseline = bestEval;

  const rounds: RoundReport[] = [];
  for (let round = 1; round <= totalRounds; round++) {
    const candidates = await sample({
      tree: options.tree,
      mutation: options.mutation,
      bank: options.bank,
      parent_version: best.version,
      count: candidatesPerRound,
      concurrency,
      seed: draw(),
      round,
      history,
    });
    const entries: RoundReport["candidates"] = [];
    for (const candidate of candidates) {
      const evaluation = await evaluate({
        benchmark,
        candidate,
        rollout: options.rollout,
        evaluator: options.evaluator,
        runs_per_case: runs,
        concurrency,
      });
      options.tree.attachEvaluation(evaluation);
      history.push({
        agent_state_version: candidate.agent_state_version,
        metrics: evaluation.metrics,
      });
      const result = await update({
        tree: options.tree,
        benchmark,
        baseline: bestEval,
        challenger: evaluation,
        runtime,
        gate_policy: gatePolicy,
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
    best_metrics: bestEval.metrics === null ? null : copyMetrics(bestEval.metrics),
  };
}
