/**
 * A Reflexion-style lesson loop: evaluate the current candidate, reflect one lesson from the
 * result into the bank, propose one child that reads the bank, and let the gate decide. The
 * bank is append-only, so a later round sees every earlier lesson. A void evaluation is never
 * reflected: its raw diagnostics stay in the record for the host, out of the bank and proposals.
 */
import type { CandidateTree } from "../candidate-tree.js";
import { copyMetrics, copyRecord } from "../copy.js";
import type { ExperienceBank } from "../experience-bank.js";
import type { EvaluatorPort, MutationPort, ReflectorPort, RolloutPort } from "../ports.js";
import { DEFAULT_CONCURRENCY, evaluate, sample, update } from "../primitives.js";
import { mulberry32 } from "../rng.js";
import type { Benchmark, GatePolicy, Runtime } from "../types.js";
import type { AlgorithmReport, RoundReport } from "./report.js";

export interface ReflexionOptions {
  tree: CandidateTree;
  bank: ExperienceBank;
  benchmark: Benchmark;
  mutation: MutationPort;
  reflector: ReflectorPort;
  rollout: RolloutPort;
  evaluator: EvaluatorPort;
  runtime: Runtime;
  rounds?: number;
  runs_per_case?: number;
  concurrency?: number;
  seed?: number;
  gate_policy?: GatePolicy;
}

export async function reflexionLoop(options: ReflexionOptions): Promise<AlgorithmReport> {
  const {
    runs_per_case: runs = 2,
    rounds: totalRounds = 3,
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

  let current = options.tree.current();
  let currentEval = await evaluate({
    benchmark,
    candidate: current,
    rollout: options.rollout,
    evaluator: options.evaluator,
    runs_per_case: runs,
    concurrency,
  });
  options.tree.attachEvaluation(currentEval);
  const baseline = currentEval;

  const rounds: RoundReport[] = [];
  for (let round = 1; round <= totalRounds; round++) {
    // A void evaluation's failed_runs carry raw judge diagnostics: they stay with the host, never the lesson path.
    const reflectionSeed = draw();
    let lesson: string | undefined;
    if (currentEval.metrics !== null) {
      lesson = await options.reflector.reflect({
        agent_state_version: current.agent_state_version,
        // A deep copy: an in-place edit or a throw by the reflector cannot reach the
        // evaluation the loop holds, the tree's attached record, or a later round.
        evaluation: copyRecord(currentEval),
        lessons: options.bank.list(),
        seed: reflectionSeed,
        round,
      });
      await options.bank.append({
        text: lesson,
        agent_state_version: current.agent_state_version,
        benchmark_id: benchmark.id,
      });
    }
    const [candidate] = await sample({
      tree: options.tree,
      mutation: options.mutation,
      bank: options.bank,
      parent_version: current.version,
      count: 1,
      concurrency,
      seed: draw(),
      round,
      history: [{ agent_state_version: current.agent_state_version, metrics: currentEval.metrics }],
    });
    const evaluation = await evaluate({
      benchmark,
      candidate: candidate!,
      rollout: options.rollout,
      evaluator: options.evaluator,
      runs_per_case: runs,
      concurrency,
    });
    options.tree.attachEvaluation(evaluation);
    const result = await update({
      tree: options.tree,
      benchmark,
      baseline: currentEval,
      challenger: evaluation,
      runtime,
      gate_policy: gatePolicy,
    });
    rounds.push({
      round,
      ...(lesson === undefined ? {} : { lesson }),
      candidates: [
        {
          version: candidate!.version,
          evaluation,
          approved: result.approved,
          reasons: result.reasons,
        },
      ],
    });
    if (result.approved) {
      current = candidate!;
      currentEval = evaluation;
    }
  }
  return {
    algorithm: "reflexion",
    seed,
    baseline,
    rounds,
    best_version: current.version,
    best_metrics: currentEval.metrics === null ? null : copyMetrics(currentEval.metrics),
  };
}
