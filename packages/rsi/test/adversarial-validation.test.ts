/**
 * Adversarial validation, parity, immutability, and state-machine regressions.
 *
 * - Given negative usage on one rollout that cancels a larger value on another, When evaluate
 *   runs, Then the negative run fails before grading and voids the matrix so Pareto cannot promote.
 * - Given null, omitted, boolean, non-finite, string, non-integer token, or overflowing rollout
 *   usage, When evaluate runs, Then each invalid rollout fails before grading and voids the matrix;
 *   explicit zero usage remains valid.
 * - Given tampered records (negative or fractional usage even with resealed IDs, bogus min/max/stddev,
 *   malformed failed_runs, non-evaluation failure codes, empty failed_runs, duplicate benchmark
 *   case IDs, empty runtime fields, permuted per_case), When update runs, Then invalid inputs are
 *   refused without mutating the tree (preserving both pending and promoted versions) while genuine
 *   evaluation_failed records with intact failed_runs still retire non-root challengers.
 * - Given explicit null, boolean, NaN, Infinity, non-integer, or non-positive options to runPool,
 *   sample, evaluate, oproSearch, reflexionLoop, or mulberry32, When invoked, Then invalid inputs
 *   are rejected before calling any port or mutating state.
 * - Given tampered persistence payloads (cycles, duplicate versions, rejected root, float/NaN
 *   next_version, mismatched evaluation keys, leading-zero version names, prototype keys, invalid
 *   bank entries, sparse arrays, malformed proofs), When restored or verified, Then invariants hold.
 */
import { describe, expect, it, vi } from "vitest";
import {
  CandidateTree,
  ExperienceBank,
  canonicalize,
  evaluate,
  evaluationId,
  mulberry32,
  oproSearch,
  randInt,
  reflexionLoop,
  runPool,
  sample,
  update,
  verifyProofIntegrity,
} from "../src/index.js";
import type {
  Benchmark,
  EvaluatorPort,
  MutationPort,
  ReflectorPort,
  RolloutPort,
  RolloutResult,
  Runtime,
} from "../src/index.js";

const oneCaseBenchmark: Benchmark = {
  id: "bench-one",
  status: "published",
  cases: [{ id: "CASE-1", prompt: "Answer the prompt." }],
};

const twoCaseBenchmark: Benchmark = {
  id: "bench-two",
  status: "published",
  cases: [
    { id: "CASE-A", prompt: "Alpha" },
    { id: "CASE-B", prompt: "Beta" },
  ],
};

const runtime: Runtime = { provider: "mock", model_id: "test-model" };

const fixedJudge = (score = 80): EvaluatorPort => ({
  async judge() {
    return { score };
  },
});

const okRollout = (overrides: Partial<RolloutResult> = {}): RolloutPort => ({
  async run() {
    return {
      output: "ok",
      cost_usd: 0.01,
      duration_ms: 10,
      tokens: { input: 1, output: 1 },
      ...overrides,
    };
  },
});

describe("per-rollout usage validation", () => {
  it("rejects negative cancellation across every usage field before Pareto promotion", async () => {
    const cases: Array<{
      name: string;
      make: (runIndex: number) => RolloutResult;
    }> = [
      {
        name: "tokens.input [-1, 2]",
        make: (i) => ({
          output: "ok",
          cost_usd: 0.01,
          duration_ms: 10,
          tokens: { input: i === 0 ? -1 : 2, output: 1 },
        }),
      },
      {
        name: "tokens.output [-1, 2]",
        make: (i) => ({
          output: "ok",
          cost_usd: 0.01,
          duration_ms: 10,
          tokens: { input: 1, output: i === 0 ? -1 : 2 },
        }),
      },
      {
        name: "cost_usd [-0.01, 0.02]",
        make: (i) => ({
          output: "ok",
          cost_usd: i === 0 ? -0.01 : 0.02,
          duration_ms: 10,
          tokens: { input: 1, output: 1 },
        }),
      },
      {
        name: "duration_ms [-5, 10]",
        make: (i) => ({
          output: "ok",
          cost_usd: 0.01,
          duration_ms: i === 0 ? -5 : 10,
          tokens: { input: 1, output: 1 },
        }),
      },
    ];

    for (const scenario of cases) {
      const tree = new CandidateTree({ "AGENTS.md": "same" });
      const baseline = await evaluate({
        benchmark: oneCaseBenchmark,
        candidate: tree.get(1),
        rollout: okRollout(),
        evaluator: fixedJudge(80),
        runs_per_case: 2,
        concurrency: 1,
      });
      const v2 = tree.commit(1, { "AGENTS.md": "same" });
      const judge = vi.fn(async () => ({ score: 80 }));
      const challenger = await evaluate({
        benchmark: oneCaseBenchmark,
        candidate: v2,
        rollout: {
          async run({ run_index }) {
            return scenario.make(run_index);
          },
        },
        evaluator: { judge },
        runs_per_case: 2,
        concurrency: 1,
      });

      expect(challenger.failure_code, scenario.name).toBe("evaluation_failed");
      expect(challenger.metrics, scenario.name).toBeNull();
      expect(challenger.evaluation_id, scenario.name).toBeNull();
      expect(challenger.failed_runs.map((f) => f.run_index)).toEqual([0]);
      // Run 0 failed usage validation before grading; only run 1 reached the judge.
      expect(judge).toHaveBeenCalledTimes(1);

      const gated = await update({
        tree,
        benchmark: oneCaseBenchmark,
        baseline,
        challenger,
        runtime,
        gate_policy: "pareto",
      });
      expect(gated.approved).toBe(false);
      expect(gated.reasons).toEqual(["incomplete_matrix"]);
      expect(tree.current().version).toBe(1);
    }
  });

  it("voids null, omitted, boolean, non-finite, string, non-integer token, and bad-shape rollout results before grading", async () => {
    const badResults: Array<[string, unknown]> = [
      [
        "cost_usd null",
        { output: "ok", cost_usd: null, duration_ms: 1, tokens: { input: 1, output: 1 } },
      ],
      ["cost_usd omitted", { output: "ok", duration_ms: 1, tokens: { input: 1, output: 1 } }],
      [
        "cost_usd NaN",
        { output: "ok", cost_usd: Number.NaN, duration_ms: 1, tokens: { input: 1, output: 1 } },
      ],
      [
        "cost_usd Infinity",
        { output: "ok", cost_usd: Infinity, duration_ms: 1, tokens: { input: 1, output: 1 } },
      ],
      [
        "cost_usd -Infinity",
        { output: "ok", cost_usd: -Infinity, duration_ms: 1, tokens: { input: 1, output: 1 } },
      ],
      [
        "cost_usd bool false",
        { output: "ok", cost_usd: false, duration_ms: 1, tokens: { input: 1, output: 1 } },
      ],
      [
        "cost_usd bool true",
        { output: "ok", cost_usd: true, duration_ms: 1, tokens: { input: 1, output: 1 } },
      ],
      [
        "cost_usd string",
        { output: "ok", cost_usd: "0", duration_ms: 1, tokens: { input: 1, output: 1 } },
      ],
      [
        "duration_ms null",
        { output: "ok", cost_usd: 0, duration_ms: null, tokens: { input: 1, output: 1 } },
      ],
      [
        "duration_ms bool",
        { output: "ok", cost_usd: 0, duration_ms: false, tokens: { input: 1, output: 1 } },
      ],
      ["tokens null", { output: "ok", cost_usd: 0, duration_ms: 1, tokens: null }],
      ["tokens array", { output: "ok", cost_usd: 0, duration_ms: 1, tokens: [] }],
      [
        "tokens.input null",
        { output: "ok", cost_usd: 0, duration_ms: 1, tokens: { input: null, output: 1 } },
      ],
      [
        "tokens.input float",
        { output: "ok", cost_usd: 0, duration_ms: 1, tokens: { input: 1.5, output: 1 } },
      ],
      [
        "tokens.output float",
        { output: "ok", cost_usd: 0, duration_ms: 1, tokens: { input: 1, output: 0.25 } },
      ],
      [
        "tokens.input bool",
        { output: "ok", cost_usd: 0, duration_ms: 1, tokens: { input: true, output: 1 } },
      ],
      [
        "tokens.output string",
        { output: "ok", cost_usd: 0, duration_ms: 1, tokens: { input: 1, output: "1" } },
      ],
      [
        "output null",
        { output: null, cost_usd: 0, duration_ms: 1, tokens: { input: 1, output: 1 } },
      ],
      ["result null", null],
    ];

    const tree = new CandidateTree({ "AGENTS.md": "same" });
    for (const [label, payload] of badResults) {
      const judge = vi.fn(async () => ({ score: 80 }));
      const record = await evaluate({
        benchmark: oneCaseBenchmark,
        candidate: tree.get(1),
        rollout: {
          async run() {
            return payload as RolloutResult;
          },
        },
        evaluator: { judge },
        runs_per_case: 2,
      });
      expect(record.failure_code, label).toBe("evaluation_failed");
      expect(record.metrics, label).toBeNull();
      expect(record.evaluation_id, label).toBeNull();
      expect(record.failed_runs, label).toHaveLength(2);
      expect(judge, label).not.toHaveBeenCalled();
    }
  });

  it("accepts explicit zero usage and integer-valued float tokens, and voids float overflow", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "same" });
    const zeroRecord = await evaluate({
      benchmark: oneCaseBenchmark,
      candidate: tree.get(1),
      rollout: {
        async run() {
          return {
            output: "ok",
            cost_usd: -0,
            duration_ms: 0,
            tokens: { input: 2.0, output: 0 },
          };
        },
      },
      evaluator: fixedJudge(80),
      runs_per_case: 2,
    });
    expect(zeroRecord.failure_code).toBeNull();
    expect(zeroRecord.metrics).toEqual({
      score: 80,
      cost_usd: 0,
      duration_ms: 0,
      tokens: { input: 4, output: 0 },
    });

    const overflow = await evaluate({
      benchmark: oneCaseBenchmark,
      candidate: tree.get(1),
      rollout: {
        async run() {
          return {
            output: "ok",
            cost_usd: 1e308,
            duration_ms: 1,
            tokens: { input: 1, output: 1 },
          };
        },
      },
      evaluator: fixedJudge(80),
      runs_per_case: 2,
    });
    expect(overflow.failure_code).toBe("evaluation_failed");
    expect(overflow.metrics).toBeNull();
    expect(overflow.evaluation_id).toBeNull();
  });
});

describe("gate record-level hardening", () => {
  it("refuses malformed failed_runs without rejecting the challenger version", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "base" });
    const baseline = await evaluate({
      benchmark: oneCaseBenchmark,
      candidate: tree.get(1),
      rollout: okRollout(),
      evaluator: fixedJudge(50),
      runs_per_case: 2,
    });
    const v2 = tree.commit(1, { "AGENTS.md": "better" });
    const goodChallenger = await evaluate({
      benchmark: oneCaseBenchmark,
      candidate: v2,
      rollout: okRollout(),
      evaluator: fixedJudge(90),
      runs_per_case: 2,
    });
    const before = tree.toJSON();
    for (const badFailedRuns of [
      [null],
      ["junk"],
      [{ case_id: "", run_index: 0, failure_code: "evaluation_failed", reason: "x" }],
      [{ case_id: "CASE-1", run_index: -1, failure_code: "evaluation_failed", reason: "x" }],
      [{ case_id: "CASE-1", run_index: 0, failure_code: "bogus", reason: "x" }],
      [{ case_id: "CASE-1", run_index: 0, failure_code: "evaluation_failed", reason: null }],
    ]) {
      const malformed = {
        ...goodChallenger,
        evaluation_id: null,
        metrics: null,
        per_case: [],
        failure_code: "evaluation_failed" as const,
        failed_runs: badFailedRuns as never,
      };
      const result = await update({
        tree,
        benchmark: oneCaseBenchmark,
        baseline,
        challenger: malformed,
        runtime,
      });
      expect(result.approved).toBe(false);
      expect(result.reasons).toEqual(["incomplete_matrix"]);
      expect(tree.toJSON()).toEqual(before);
    }
    // Challenger was never consumed and can still be approved cleanly.
    const retry = await update({
      tree,
      benchmark: oneCaseBenchmark,
      baseline,
      challenger: goodChallenger,
      runtime,
    });
    expect(retry.approved).toBe(true);
  });

  it("validates failed_runs case_id, run_index type/range, uniqueness, and mixed entries before mutating state", async () => {
    const scores = [42.1, 63.6, 68.6];
    const scoreJudge: EvaluatorPort = {
      async judge({ run_index }) {
        return { score: scores[run_index]! };
      },
    };
    const tree = new CandidateTree({ "AGENTS.md": "base" });
    const baseline = await evaluate({
      benchmark: oneCaseBenchmark,
      candidate: tree.get(1),
      rollout: okRollout({ tokens: { input: 2, output: 1 } }),
      evaluator: scoreJudge,
      runs_per_case: 3,
      concurrency: 1,
    });
    const v2 = tree.commit(1, { "AGENTS.md": "better" });
    const goodChallenger = await evaluate({
      benchmark: oneCaseBenchmark,
      candidate: v2,
      rollout: okRollout({ tokens: { input: 1, output: 1 } }),
      evaluator: scoreJudge,
      runs_per_case: 3,
      concurrency: 1,
    });
    const before = tree.toJSON();
    const persistedBefore = JSON.stringify(before);

    const sparseFailed: unknown[] = [];
    sparseFailed[1] = {
      case_id: "CASE-1",
      run_index: 0,
      failure_code: "evaluation_failed",
      reason: "x",
    };

    const invalidCases: Array<[string, unknown[]]> = [
      [
        "missing case and out-of-range run_index 3",
        [{ case_id: "missing", run_index: 3, failure_code: "evaluation_failed", reason: "x" }],
      ],
      [
        "valid case with out-of-range run_index equal to runs_per_case",
        [{ case_id: "CASE-1", run_index: 3, failure_code: "evaluation_failed", reason: "x" }],
      ],
      [
        "valid case with out-of-range run_index > runs_per_case",
        [{ case_id: "CASE-1", run_index: 9, failure_code: "evaluation_failed", reason: "x" }],
      ],
      [
        "unknown case with valid run_index",
        [{ case_id: "missing", run_index: 0, failure_code: "evaluation_failed", reason: "x" }],
      ],
      [
        "non-string case_id",
        [{ case_id: 123, run_index: 0, failure_code: "evaluation_failed", reason: "x" }],
      ],
      [
        "negative run_index",
        [{ case_id: "CASE-1", run_index: -1, failure_code: "evaluation_failed", reason: "x" }],
      ],
      [
        "missing run_index",
        [{ case_id: "CASE-1", failure_code: "evaluation_failed", reason: "x" }],
      ],
      ["missing case_id", [{ run_index: 0, failure_code: "evaluation_failed", reason: "x" }]],
      [
        "fractional run_index",
        [{ case_id: "CASE-1", run_index: 1.5, failure_code: "evaluation_failed", reason: "x" }],
      ],
      [
        "boolean run_index true",
        [{ case_id: "CASE-1", run_index: true, failure_code: "evaluation_failed", reason: "x" }],
      ],
      [
        "boolean run_index false",
        [{ case_id: "CASE-1", run_index: false, failure_code: "evaluation_failed", reason: "x" }],
      ],
      [
        "string run_index",
        [{ case_id: "CASE-1", run_index: "0", failure_code: "evaluation_failed", reason: "x" }],
      ],
      [
        "NaN run_index",
        [
          {
            case_id: "CASE-1",
            run_index: Number.NaN,
            failure_code: "evaluation_failed",
            reason: "x",
          },
        ],
      ],
      [
        "Infinity run_index",
        [
          {
            case_id: "CASE-1",
            run_index: Infinity,
            failure_code: "evaluation_failed",
            reason: "x",
          },
        ],
      ],
      [
        "mixed valid and unknown case",
        [
          { case_id: "CASE-1", run_index: 0, failure_code: "evaluation_failed", reason: "ok" },
          { case_id: "missing", run_index: 1, failure_code: "evaluation_failed", reason: "bad" },
        ],
      ],
      [
        "mixed valid and out-of-range run_index",
        [
          { case_id: "CASE-1", run_index: 0, failure_code: "evaluation_failed", reason: "ok" },
          { case_id: "CASE-1", run_index: 3, failure_code: "evaluation_failed", reason: "bad" },
        ],
      ],
      [
        "duplicate (case_id, run_index) cell",
        [
          { case_id: "CASE-1", run_index: 1, failure_code: "evaluation_failed", reason: "first" },
          { case_id: "CASE-1", run_index: 1, failure_code: "evaluation_failed", reason: "dup" },
        ],
      ],
      ["sparse failed_runs array", sparseFailed],
    ];

    for (const [label, badFailedRuns] of invalidCases) {
      for (const side of ["challenger", "baseline"] as const) {
        const invalidRecord = {
          ...(side === "challenger" ? goodChallenger : baseline),
          evaluation_id: null,
          metrics: null,
          per_case: [],
          failure_code: "evaluation_failed" as const,
          failed_runs: badFailedRuns as never,
        };
        const result = await update({
          tree,
          benchmark: oneCaseBenchmark,
          baseline: side === "baseline" ? invalidRecord : baseline,
          challenger: side === "challenger" ? invalidRecord : goodChallenger,
          runtime,
          gate_policy: "pareto",
        });
        expect(result.approved, `${side}: ${label}`).toBe(false);
        expect(result.reasons, `${side}: ${label}`).toEqual(["incomplete_matrix"]);
        expect(tree.get(2).status, `${side}: ${label}`).toBe("committed");
        expect(tree.get(2).reject_reason, `${side}: ${label}`).toBeNull();
        expect(tree.current().version, `${side}: ${label}`).toBe(1);
        expect(JSON.stringify(tree.toJSON()), `${side}: ${label}`).toBe(persistedBefore);
      }
    }

    // Usage validation on complete records remains enforced without mutating state.
    const badUsage = structuredClone(goodChallenger);
    badUsage.metrics!.tokens.input = -1;
    badUsage.evaluation_id = await evaluationId({
      benchmark_content_sha256: badUsage.benchmark_content_sha256,
      bundle_sha256: badUsage.bundle_sha256,
      agent_state_version: badUsage.agent_state_version,
      runs_per_case: badUsage.runs_per_case,
      metrics: badUsage.metrics!,
    });
    const usageRes = await update({
      tree,
      benchmark: oneCaseBenchmark,
      baseline,
      challenger: badUsage,
      runtime,
      gate_policy: "pareto",
    });
    expect(usageRes.approved).toBe(false);
    expect(usageRes.reasons).toEqual(["invalid_usage"]);
    expect(JSON.stringify(tree.toJSON())).toBe(persistedBefore);

    // Retrying with the real challenger still succeeds on a copy of the intact persisted tree.
    const retryTree = CandidateTree.fromJSON(JSON.parse(persistedBefore));
    const retry = await update({
      tree: retryTree,
      benchmark: oneCaseBenchmark,
      baseline,
      challenger: goodChallenger,
      runtime,
      gate_policy: "pareto",
    });
    expect(retry.approved).toBe(true);
    expect(retryTree.current().version).toBe(2);

    // A legitimate failed evaluation (valid case_id and run_index in [0, runs_per_case)) rejects v2.
    const legitimateFailure = {
      ...goodChallenger,
      evaluation_id: null,
      metrics: null,
      per_case: [],
      failure_code: "evaluation_failed" as const,
      failed_runs: [
        {
          case_id: "CASE-1",
          run_index: 0,
          failure_code: "evaluation_failed" as const,
          reason: "r0",
        },
        {
          case_id: "CASE-1",
          run_index: 2,
          failure_code: "evaluation_failed" as const,
          reason: "r2",
        },
      ],
    };
    const legitRes = await update({
      tree,
      benchmark: oneCaseBenchmark,
      baseline,
      challenger: legitimateFailure,
      runtime,
      gate_policy: "pareto",
    });
    expect(legitRes.approved).toBe(false);
    expect(legitRes.reasons).toEqual(["incomplete_matrix"]);
    expect(tree.get(2).status).toBe("rejected");
    expect(tree.get(2).reject_reason).toBe("incomplete_matrix");
    expect(tree.current().version).toBe(1);
  });

  it("preserves promoted and pending v2 on non-evaluation failures or empty/corrupted failure evidence, while genuine evaluation_failed still retires v2", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "v1" });
    const v1 = tree.get(1);
    const v2 = tree.commit(1, { "AGENTS.md": "v2" });
    const baseline = await evaluate({
      benchmark: oneCaseBenchmark,
      candidate: v1,
      rollout: okRollout(),
      evaluator: fixedJudge(60),
      runs_per_case: 2,
    });
    const challenger = await evaluate({
      benchmark: oneCaseBenchmark,
      candidate: v2,
      rollout: okRollout(),
      evaluator: fixedJudge(80),
      runs_per_case: 2,
    });
    const pendingSnapshot = tree.toJSON();

    const promoted = await update({
      tree,
      benchmark: oneCaseBenchmark,
      baseline,
      challenger,
      runtime,
    });
    expect(promoted.approved).toBe(true);
    expect(tree.current().version).toBe(2);
    const promotedSnapshot = tree.toJSON();

    const throwingJudge: EvaluatorPort = {
      async judge() {
        throw new Error("grader crashed");
      },
    };
    const makeInvalidVariants = async (candidate: typeof v1) => {
      const invalidReqConcurrency = await evaluate({
        benchmark: oneCaseBenchmark,
        candidate,
        rollout: okRollout(),
        evaluator: fixedJudge(60),
        runs_per_case: 2,
        concurrency: 0,
      });
      expect(invalidReqConcurrency.failure_code).toBe("invalid_request");
      expect(invalidReqConcurrency.failed_runs).toEqual([]);

      const invalidReqEmptyBundle = await evaluate({
        benchmark: oneCaseBenchmark,
        candidate,
        rollout: okRollout(),
        evaluator: fixedJudge(60),
        runs_per_case: 2,
        bundle_sha256: "",
      });
      expect(invalidReqEmptyBundle.failure_code).toBe("invalid_request");
      expect(invalidReqEmptyBundle.failed_runs).toEqual([]);

      const genuineFailed = await evaluate({
        benchmark: oneCaseBenchmark,
        candidate,
        rollout: okRollout(),
        evaluator: throwingJudge,
        runs_per_case: 2,
      });
      expect(genuineFailed.failure_code).toBe("evaluation_failed");
      expect(genuineFailed.failed_runs).toHaveLength(2);

      const nonRetiring: Array<[string, typeof genuineFailed]> = [
        ["invalid_request from concurrency=0", invalidReqConcurrency],
        ["invalid_request from empty bundle_sha256", invalidReqEmptyBundle],
        [
          "invalid_request with forged failed_runs",
          { ...genuineFailed, failure_code: "invalid_request" },
        ],
        [
          "benchmark_invalid with empty failed_runs",
          { ...genuineFailed, failure_code: "benchmark_invalid", failed_runs: [] },
        ],
        [
          "benchmark_invalid with forged failed_runs",
          { ...genuineFailed, failure_code: "benchmark_invalid" },
        ],
        [
          "version_changed with empty failed_runs",
          { ...genuineFailed, failure_code: "version_changed", failed_runs: [] },
        ],
        [
          "version_changed with forged failed_runs",
          { ...genuineFailed, failure_code: "version_changed" },
        ],
        ["evaluation_failed with failed_runs cleared to []", { ...genuineFailed, failed_runs: [] }],
        [
          "evaluation_failed with failed_runs item failure_code=invalid_request",
          {
            ...genuineFailed,
            failed_runs: [
              {
                case_id: "CASE-1",
                run_index: 0,
                failure_code: "invalid_request",
                reason: "bad concurrency",
              },
            ],
          },
        ],
        [
          "evaluation_failed with mixed evaluation_failed and version_changed items",
          {
            ...genuineFailed,
            failed_runs: [
              {
                case_id: "CASE-1",
                run_index: 0,
                failure_code: "evaluation_failed",
                reason: "boom",
              },
              {
                case_id: "CASE-1",
                run_index: 1,
                failure_code: "version_changed",
                reason: "stale",
              },
            ],
          },
        ],
        [
          "evaluation_failed with failed_runs item failure_code=benchmark_invalid",
          {
            ...genuineFailed,
            failed_runs: [
              {
                case_id: "CASE-1",
                run_index: 0,
                failure_code: "benchmark_invalid",
                reason: "bad bench",
              },
            ],
          },
        ],
        ["evaluation_failed with empty bundle_sha256", { ...genuineFailed, bundle_sha256: "" }],
      ];
      return { nonRetiring, genuineFailed };
    };

    const v1Variants = await makeInvalidVariants(v1);
    const v2Variants = await makeInvalidVariants(v2);

    for (const [stateName, snapshot, expectedCurrent] of [
      ["promoted v2", promotedSnapshot, 2],
      ["pending v2", pendingSnapshot, 1],
    ] as const) {
      for (const [side, variants] of [
        ["baseline", v1Variants.nonRetiring],
        ["challenger", v2Variants.nonRetiring],
      ] as const) {
        for (const [label, invalidRecord] of variants) {
          const checkTree = CandidateTree.fromJSON(snapshot);
          const res = await update({
            tree: checkTree,
            benchmark: oneCaseBenchmark,
            baseline: side === "baseline" ? invalidRecord : baseline,
            challenger: side === "challenger" ? invalidRecord : challenger,
            runtime,
          });
          expect(res, `${stateName} ${side}: ${label}`).toEqual({
            approved: false,
            proof: null,
            regressions: [],
            reasons: ["incomplete_matrix"],
          });
          expect(checkTree.current().version, `${stateName} ${side}: ${label}`).toBe(
            expectedCurrent,
          );
          expect(checkTree.get(2).status, `${stateName} ${side}: ${label}`).toBe("committed");
          expect(checkTree.get(2).reject_reason, `${stateName} ${side}: ${label}`).toBeNull();
          expect(checkTree.toJSON(), `${stateName} ${side}: ${label}`).toEqual(snapshot);
        }
      }

      // Positive control: genuine evaluation_failed with intact failed_runs still retires v2.
      for (const [side, failedBaseline, failedChallenger] of [
        ["baseline", v1Variants.genuineFailed, challenger],
        ["challenger", baseline, v2Variants.genuineFailed],
      ] as const) {
        const controlTree = CandidateTree.fromJSON(snapshot);
        const res = await update({
          tree: controlTree,
          benchmark: oneCaseBenchmark,
          baseline: failedBaseline,
          challenger: failedChallenger,
          runtime,
        });
        expect(res.approved, `${stateName} control ${side}`).toBe(false);
        expect(res.reasons, `${stateName} control ${side}`).toEqual(["incomplete_matrix"]);
        expect(controlTree.get(2).status, `${stateName} control ${side}`).toBe("rejected");
        expect(controlTree.get(2).reject_reason, `${stateName} control ${side}`).toBe(
          "incomplete_matrix",
        );
        expect(controlTree.current().version, `${stateName} control ${side}`).toBe(1);
      }
    }
  });

  it("refuses duplicate benchmark case IDs and empty runtime fields without mutating the tree", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "a" });
    const baseline = await evaluate({
      benchmark: oneCaseBenchmark,
      candidate: tree.get(1),
      rollout: okRollout(),
      evaluator: fixedJudge(50),
      runs_per_case: 2,
    });
    const v2 = tree.commit(1, { "AGENTS.md": "b" });
    const challenger = await evaluate({
      benchmark: oneCaseBenchmark,
      candidate: v2,
      rollout: okRollout(),
      evaluator: fixedJudge(90),
      runs_per_case: 2,
    });
    const before = tree.toJSON();

    const dupBench: Benchmark = {
      id: "bench-one",
      status: "published",
      cases: [
        { id: "CASE-1", prompt: "a" },
        { id: "CASE-1", prompt: "b" },
      ],
    };
    const dupRes = await update({ tree, benchmark: dupBench, baseline, challenger, runtime });
    expect(dupRes.reasons).toEqual(["benchmark_mismatch"]);
    expect(tree.toJSON()).toEqual(before);

    for (const badRuntime of [
      { provider: "", model_id: "m" },
      { provider: "p", model_id: "" },
    ]) {
      const rtRes = await update({
        tree,
        benchmark: oneCaseBenchmark,
        baseline,
        challenger,
        runtime: badRuntime,
      });
      expect(rtRes.reasons).toEqual(["invalid_request"]);
      expect(tree.toJSON()).toEqual(before);
    }
  });

  it("orders regressions in benchmark case order even when baseline.per_case is permuted", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "base" });
    const baseline = await evaluate({
      benchmark: twoCaseBenchmark,
      candidate: tree.get(1),
      rollout: okRollout(),
      evaluator: fixedJudge(80),
      runs_per_case: 2,
    });
    const v2 = tree.commit(1, { "AGENTS.md": "worse" });
    const challenger = await evaluate({
      benchmark: twoCaseBenchmark,
      candidate: v2,
      rollout: okRollout(),
      evaluator: fixedJudge(40),
      runs_per_case: 2,
    });
    const permutedBaseline = {
      ...baseline,
      per_case: [...baseline.per_case].reverse(),
    };
    const override = {
      approved_by: "reviewer",
      approved_at: "2026-12-26T00:00:00Z",
      reason: "waived",
      acknowledged_regressions: ["CASE-A", "CASE-B"],
    };
    const treeA = CandidateTree.fromJSON(tree.toJSON());
    const treeB = CandidateTree.fromJSON(tree.toJSON());
    const resNormal = await update({
      tree: treeA,
      benchmark: twoCaseBenchmark,
      baseline,
      challenger,
      runtime,
      override,
    });
    const resPermuted = await update({
      tree: treeB,
      benchmark: twoCaseBenchmark,
      baseline: permutedBaseline,
      challenger,
      runtime,
      override,
    });
    expect(resNormal.regressions.map((r) => r.case_id)).toEqual(["CASE-A", "CASE-B"]);
    expect(resPermuted.regressions.map((r) => r.case_id)).toEqual(["CASE-A", "CASE-B"]);
    expect(resPermuted.proof!.proof_sha256).toBe(resNormal.proof!.proof_sha256);
  });
});

describe("option and config validation across primitives and algorithms", () => {
  it("rejects invalid concurrency in runPool and invalid seeds in mulberry32/randInt", async () => {
    const tasks = [async () => 1];
    for (const bad of [null, 0, -1, 1.5, Number.NaN, Infinity, true, "2"]) {
      await expect(runPool(tasks, bad as never)).rejects.toThrow(/concurrency/);
    }
    for (const bad of [null, undefined, true, false, Number.NaN, Infinity, -Infinity, "7"]) {
      expect(() => mulberry32(bad as never)).toThrow(/seed/);
    }
    const rng = mulberry32(7);
    for (const bad of [null, 0, -2, 1.5, Number.NaN, true]) {
      expect(() => randInt(rng, bad as never)).toThrow(/positive integer/);
    }
  });

  it("rejects invalid options and invalid proposal file maps atomically in sample", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "root" });
    const bank = new ExperienceBank();
    const propose = vi.fn(async () => ({ "AGENTS.md": "next" }));
    const mutation: MutationPort = { propose };

    for (const extra of [
      { count: null },
      { count: 0 },
      { count: -1 },
      { count: 1.5 },
      { count: Number.NaN },
      { count: true },
      { concurrency: null },
      { concurrency: 0 },
      { concurrency: Number.NaN },
      { round: null },
      { round: -1 },
      { round: 1.5 },
      { seed: null },
      { seed: Number.NaN },
      { parent_version: null },
      { parent_version: 0 },
      { parent_version: 1.5 },
    ]) {
      await expect(
        sample({ tree, bank, mutation, seed: 1, round: 1, ...(extra as Record<string, unknown>) }),
      ).rejects.toThrow();
    }
    expect(propose).not.toHaveBeenCalled();

    // If the second proposal returns null or non-string content, no candidate is committed.
    let call = 0;
    const before = tree.toJSON();
    await expect(
      sample({
        tree,
        bank,
        seed: 1,
        round: 1,
        count: 2,
        mutation: {
          async propose() {
            call += 1;
            return (call === 1 ? { "AGENTS.md": "ok" } : null) as never;
          },
        },
      }),
    ).rejects.toThrow(/files/);
    expect(tree.toJSON()).toEqual(before);
  });

  it("rejects invalid concurrency, bundle_sha256, and malformed benchmarks in evaluate", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "root" });
    const rolloutSpy = vi.fn(async () => ({
      output: "ok",
      cost_usd: 0,
      duration_ms: 1,
      tokens: { input: 1, output: 1 },
    }));
    for (const extra of [
      { concurrency: null },
      { concurrency: 0 },
      { concurrency: Number.NaN },
      { concurrency: 1.5 },
      { concurrency: true },
      { bundle_sha256: null },
      { bundle_sha256: "" },
    ]) {
      const rec = await evaluate({
        benchmark: oneCaseBenchmark,
        candidate: tree.get(1),
        rollout: { run: rolloutSpy },
        evaluator: fixedJudge(50),
        ...(extra as Record<string, unknown>),
      });
      expect(rec.failure_code).toBe("invalid_request");
    }
    const sparseCases: Benchmark["cases"] = [];
    sparseCases[0] = { id: "C1", prompt: "hi" };
    sparseCases[2] = { id: "C3", prompt: "yo" };
    const invalidBenchmarks: Array<[string, unknown]> = [
      ["empty benchmark id", { id: "", status: "published", cases: [{ id: "C1", prompt: "hi" }] }],
      ["array benchmark id", { id: [], status: "published", cases: [{ id: "C1", prompt: "hi" }] }],
      ["object benchmark id", { id: {}, status: "published", cases: [{ id: "C1", prompt: "hi" }] }],
      ["null benchmark", null],
      ["array benchmark", []],
      ["sparse cases", { id: "b", status: "published", cases: sparseCases }],
      ["list case id", { id: "b", status: "published", cases: [{ id: [], prompt: "hi" }] }],
      ["dict case id", { id: "b", status: "published", cases: [{ id: {}, prompt: "hi" }] }],
      ["numeric case id", { id: "b", status: "published", cases: [{ id: 123, prompt: "hi" }] }],
      ["boolean case id", { id: "b", status: "published", cases: [{ id: true, prompt: "hi" }] }],
      ["null case id", { id: "b", status: "published", cases: [{ id: null, prompt: "hi" }] }],
      ["empty case id", { id: "b", status: "published", cases: [{ id: "", prompt: "hi" }] }],
      ["missing case id", { id: "b", status: "published", cases: [{ prompt: "hi" }] }],
      [
        "mixed valid and list case id",
        {
          id: "b",
          status: "published",
          cases: [
            { id: "C1", prompt: "a" },
            { id: [], prompt: "b" },
          ],
        },
      ],
      [
        "duplicate case ids",
        {
          id: "b",
          status: "published",
          cases: [
            { id: "C1", prompt: "a" },
            { id: "C1", prompt: "b" },
          ],
        },
      ],
      ["null case entry", { id: "b", status: "published", cases: [null] }],
      ["array case entry", { id: "b", status: "published", cases: [[]] }],
      ["string case entry", { id: "b", status: "published", cases: ["C1"] }],
      ["array prompt", { id: "b", status: "published", cases: [{ id: "C1", prompt: [] }] }],
    ];
    for (const [label, badBench] of invalidBenchmarks) {
      const rec = await evaluate({
        benchmark: badBench as Benchmark,
        candidate: tree.get(1),
        rollout: { run: rolloutSpy },
        evaluator: fixedJudge(50),
      });
      expect(rec.failure_code, label).toBe("benchmark_invalid");
      expect(rec.metrics, label).toBeNull();
      expect(rec.evaluation_id, label).toBeNull();
      expect(rec.per_case, label).toEqual([]);
      expect(rec.failed_runs, label).toEqual([]);
    }
    expect(rolloutSpy).not.toHaveBeenCalled();

    const baseline = await evaluate({
      benchmark: oneCaseBenchmark,
      candidate: tree.get(1),
      rollout: okRollout(),
      evaluator: fixedJudge(50),
      runs_per_case: 2,
    });
    const v2 = tree.commit(1, { "AGENTS.md": "better" });
    const challenger = await evaluate({
      benchmark: oneCaseBenchmark,
      candidate: v2,
      rollout: okRollout(),
      evaluator: fixedJudge(90),
      runs_per_case: 2,
    });
    const before = tree.toJSON();
    for (const [label, badBench] of invalidBenchmarks) {
      const res = await update({
        tree,
        benchmark: badBench as Benchmark,
        baseline,
        challenger,
        runtime,
      });
      expect(res.approved, label).toBe(false);
      expect(res.reasons, label).toEqual(["benchmark_mismatch"]);
      expect(tree.toJSON(), label).toEqual(before);
    }

    // Non-empty whitespace-only case ID is accepted as a non-empty string consistently across SDKs.
    const wsRecord = await evaluate({
      benchmark: { id: "b", status: "published", cases: [{ id: "   ", prompt: "hi" }] },
      candidate: tree.get(1),
      rollout: okRollout(),
      evaluator: fixedJudge(50),
      runs_per_case: 2,
    });
    expect(wsRecord.failure_code).toBeNull();
    expect(wsRecord.per_case.map((c) => c.case_id)).toEqual(["   "]);
  });

  it("rejects explicit null and invalid options before any port runs in oproSearch and reflexionLoop", async () => {
    for (const badExtra of [
      { rounds: null },
      { rounds: -1 },
      { rounds: 1.5 },
      { rounds: Number.NaN },
      { rounds: true },
      { concurrency: null },
      { concurrency: 0 },
      { concurrency: Number.NaN },
      { seed: null },
      { seed: Number.NaN },
      { seed: true },
      { gate_policy: null },
      { gate_policy: "bogus" },
      { runs_per_case: Number.NaN },
      { runs_per_case: Infinity },
    ]) {
      const tree = new CandidateTree({ "AGENTS.md": "root" });
      const bank = new ExperienceBank();
      const before = tree.toJSON();
      const rolloutSpy = vi.fn(okRollout().run);
      const judgeSpy = vi.fn(fixedJudge(50).judge);
      const proposeSpy = vi.fn(async () => ({ "AGENTS.md": "next" }));
      const reflectSpy = vi.fn(async () => "lesson");
      const baseOpts = {
        tree,
        bank,
        benchmark: oneCaseBenchmark,
        mutation: { propose: proposeSpy } as MutationPort,
        reflector: { reflect: reflectSpy } as ReflectorPort,
        rollout: { run: rolloutSpy },
        evaluator: { judge: judgeSpy },
        runtime,
        ...(badExtra as Record<string, unknown>),
      };
      await expect(oproSearch(baseOpts)).rejects.toThrow();
      await expect(reflexionLoop(baseOpts)).rejects.toThrow();
      expect(rolloutSpy).not.toHaveBeenCalled();
      expect(judgeSpy).not.toHaveBeenCalled();
      expect(proposeSpy).not.toHaveBeenCalled();
      expect(reflectSpy).not.toHaveBeenCalled();
      expect(tree.toJSON()).toEqual(before);
      expect(bank.list()).toEqual([]);
    }

    // OPRO-specific candidates_per_round validation
    for (const bad of [null, 0, -1, 1.5, Number.NaN, true]) {
      const tree = new CandidateTree({ "AGENTS.md": "root" });
      const rolloutSpy = vi.fn(okRollout().run);
      await expect(
        oproSearch({
          tree,
          bank: new ExperienceBank(),
          benchmark: oneCaseBenchmark,
          mutation: { propose: async () => ({ "AGENTS.md": "next" }) },
          rollout: { run: rolloutSpy },
          evaluator: fixedJudge(50),
          runtime,
          candidates_per_round: bad as never,
        }),
      ).rejects.toThrow(/candidates_per_round/);
      expect(rolloutSpy).not.toHaveBeenCalled();
    }
  });

  it("snapshots benchmark/runtime across algorithm rounds and detaches best_metrics", async () => {
    const benchmark = structuredClone(oneCaseBenchmark);
    const rt = { ...runtime };
    const tree = new CandidateTree({ "AGENTS.md": "0" });
    const report = await oproSearch({
      tree,
      bank: new ExperienceBank(),
      benchmark,
      mutation: {
        async propose() {
          benchmark.id = "mutated";
          rt.model_id = "mutated";
          return { "AGENTS.md": "100" };
        },
      },
      rollout: {
        async run({ files }) {
          return {
            output: files["AGENTS.md"]!,
            cost_usd: 0.01,
            duration_ms: 1,
            tokens: { input: 1, output: 1 },
          };
        },
      },
      evaluator: {
        async judge({ output }) {
          return { score: Number(output) };
        },
      },
      runtime: rt,
      rounds: 1,
      candidates_per_round: 1,
      seed: 1,
    });
    expect(report.best_version).toBe(2);
    expect(report.rounds[0]!.candidates[0]!.approved).toBe(true);
    report.best_metrics!.score = 0;
    expect(report.rounds[0]!.candidates[0]!.evaluation.metrics!.score).toBe(100);
  });
});

describe("CandidateTree, ExperienceBank, and canonicalize hardening", () => {
  it("rejects tampered CandidateTree JSON (cycles, duplicates, rejected root, bad next_version, mismatched eval keys, leading-zero versions)", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "root" });
    const v2 = tree.commit(1, { "AGENTS.md": "two" });
    const v3 = tree.commit(2, { "AGENTS.md": "three" });
    const ev1 = await evaluate({
      benchmark: oneCaseBenchmark,
      candidate: tree.get(1),
      rollout: okRollout(),
      evaluator: fixedJudge(50),
    });
    tree.attachEvaluation(ev1);
    const base = tree.toJSON();

    // Self-loop on v2
    const selfLoop = structuredClone(base);
    selfLoop.candidates.find((c) => c.version === v2.version)!.parent_version = v2.version;
    expect(() => CandidateTree.fromJSON(selfLoop)).toThrow(/cycle/);

    // 2-node cycle v2 <-> v3
    const cycle = structuredClone(base);
    cycle.candidates.find((c) => c.version === v2.version)!.parent_version = v3.version;
    cycle.candidates.find((c) => c.version === v3.version)!.parent_version = v2.version;
    expect(() => CandidateTree.fromJSON(cycle)).toThrow(/cycle/);

    // Duplicate candidate version
    const dup = structuredClone(base);
    dup.candidates.push(structuredClone(dup.candidates[0]!));
    expect(() => CandidateTree.fromJSON(dup)).toThrow(/duplicate/);

    // Rejected root
    const rejectedRoot = structuredClone(base);
    rejectedRoot.candidates[0]!.status = "rejected";
    expect(() => CandidateTree.fromJSON(rejectedRoot)).toThrow(/root/);

    // Non-integer / NaN next_version
    for (const badNext of [2.5, Number.NaN, Infinity, null, true]) {
      const bad = structuredClone(base);
      bad.next_version = badNext as never;
      expect(() => CandidateTree.fromJSON(bad)).toThrow(/next_version/);
    }

    // Mismatched evaluation key vs record.agent_state_version
    const mismatchedEval = structuredClone(base);
    mismatchedEval.evaluations["v2"] = structuredClone(ev1);
    expect(() => CandidateTree.fromJSON(mismatchedEval)).toThrow(/does not match/);

    // Leading-zero version key
    expect(() => tree.attachEvaluation({ ...ev1, agent_state_version: "v01" })).toThrow(
      /not an agent_state_version/,
    );

    // Failed commit must not consume a version number
    const nextBefore = tree.toJSON().next_version;
    expect(() => tree.commit(1, { "AGENTS.md": 123 as never })).toThrow();
    expect(() => tree.commit(999, { "AGENTS.md": "ok" })).toThrow();
    expect(tree.toJSON().next_version).toBe(nextBefore);
  });

  it("handles __proto__ file keys safely without polluting Object.prototype", () => {
    const parsed = JSON.parse('{"__proto__":"safe","AGENTS.md":"ok"}') as Record<string, string>;
    const tree = new CandidateTree(parsed);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(tree.current().files, "__proto__")).toBe(true);
    expect(tree.current().files["__proto__"]).toBe("safe");
  });

  it("validates ExperienceBank entries and strips extra fields on restore", async () => {
    const bank = new ExperienceBank();
    await expect(
      bank.append({ text: 123 as never, agent_state_version: "v1", benchmark_id: "b" }),
    ).rejects.toThrow();
    await expect(
      bank.append({ text: "ok", agent_state_version: undefined as never, benchmark_id: "b" }),
    ).rejects.toThrow();

    const entry = await bank.append({ text: "ok", agent_state_version: "v1", benchmark_id: "b" });
    const restored = ExperienceBank.fromJSON({
      entries: [{ ...entry, extra: "leak" } as never],
    });
    expect(restored.list()).toEqual([entry]);
    expect("extra" in restored.list()[0]!).toBe(false);
    expect(() =>
      ExperienceBank.fromJSON({
        entries: [{ id: "", text: "x", agent_state_version: null, benchmark_id: null }],
      }),
    ).toThrow();
  });

  it("rejects sparse arrays in canonicalize and handles malformed proofs safely in verifyProofIntegrity", async () => {
    const sparse: unknown[] = [];
    sparse[0] = 1;
    sparse[2] = 3;
    expect(() => canonicalize(sparse)).toThrow(/undefined/);
    expect(await verifyProofIntegrity(null as never)).toBe(false);
    expect(await verifyProofIntegrity({ proof_sha256: 123 } as never)).toBe(false);
    expect(await verifyProofIntegrity({ proof_sha256: "abc", bad: Number.NaN } as never)).toBe(
      false,
    );
  });

  it("voids unsafe integer token counts and token sum overflow past MAX_SAFE_INTEGER", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "same" });
    const judge = vi.fn(async () => ({ score: 80 }));
    const unsafePerRun = await evaluate({
      benchmark: oneCaseBenchmark,
      candidate: tree.get(1),
      rollout: {
        async run() {
          return {
            output: "ok",
            cost_usd: 0.01,
            duration_ms: 10,
            tokens: { input: Number.MAX_SAFE_INTEGER + 1, output: 1 },
          };
        },
      },
      evaluator: { judge },
      runs_per_case: 2,
    });
    expect(unsafePerRun.failure_code).toBe("evaluation_failed");
    expect(unsafePerRun.metrics).toBeNull();
    expect(judge).not.toHaveBeenCalled();

    // Two valid safe-integer rollouts whose sum exceeds MAX_SAFE_INTEGER must also void.
    const sumOverflow = await evaluate({
      benchmark: oneCaseBenchmark,
      candidate: tree.get(1),
      rollout: {
        async run({ run_index }) {
          return {
            output: "ok",
            cost_usd: 0.01,
            duration_ms: 10,
            tokens: { input: run_index === 0 ? Number.MAX_SAFE_INTEGER : 1, output: 1 },
          };
        },
      },
      evaluator: fixedJudge(80),
      runs_per_case: 2,
    });
    expect(sumOverflow.failure_code).toBe("evaluation_failed");
    expect(sumOverflow.metrics).toBeNull();
    expect(sumOverflow.evaluation_id).toBeNull();
  });

  it("rejects unsafe integer versions and guards commit() at MAX_SAFE_INTEGER", () => {
    const base = new CandidateTree({ "AGENTS.md": "root" }).toJSON();
    // next_version = 2**53 must be rejected at restore so commit() cannot reuse/overwrite it.
    const unsafeNext = structuredClone(base);
    unsafeNext.next_version = Number.MAX_SAFE_INTEGER + 1;
    expect(() => CandidateTree.fromJSON(unsafeNext)).toThrow(/next_version/);

    // candidate.version = 2**53 must also be rejected.
    const unsafeCand = structuredClone(base);
    unsafeCand.candidates.push({
      version: Number.MAX_SAFE_INTEGER + 1,
      parent_version: 1,
      agent_state_version: `v${Number.MAX_SAFE_INTEGER + 1}`,
      files: { "AGENTS.md": "x" },
      status: "committed",
      note: "",
      reject_reason: null,
    });
    expect(() => CandidateTree.fromJSON(unsafeCand)).toThrow(/candidate version/);

    // Committing once at MAX_SAFE_INTEGER succeeds; the second commit must throw, not reuse.
    const atLimit = structuredClone(base);
    atLimit.next_version = Number.MAX_SAFE_INTEGER;
    const restored = CandidateTree.fromJSON(atLimit);
    const last = restored.commit(1, { "AGENTS.md": "last" });
    expect(last.version).toBe(Number.MAX_SAFE_INTEGER);
    expect(() => restored.commit(1, { "AGENTS.md": "overflow" })).toThrow(/limit/);
    expect(restored.get(Number.MAX_SAFE_INTEGER).files["AGENTS.md"]).toBe("last");
  });

  it("handles non-JCS and non-cloneable benchmark extra fields without uncaught throws", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "base" });
    const baseline = await evaluate({
      benchmark: oneCaseBenchmark,
      candidate: tree.get(1),
      rollout: okRollout(),
      evaluator: fixedJudge(50),
      runs_per_case: 2,
    });
    const v2 = tree.commit(1, { "AGENTS.md": "better" });
    const challenger = await evaluate({
      benchmark: oneCaseBenchmark,
      candidate: v2,
      rollout: okRollout(),
      evaluator: fixedJudge(90),
      runs_per_case: 2,
    });
    const before = tree.toJSON();

    const nonCloneableBench = {
      id: "bench-one",
      status: "published",
      cases: [{ id: "CASE-1", prompt: "Answer the prompt.", fn: () => 1 }],
    } as unknown as Benchmark;
    const evalNonCloneable = await evaluate({
      benchmark: nonCloneableBench,
      candidate: tree.get(1),
      rollout: okRollout(),
      evaluator: fixedJudge(50),
    });
    expect(evalNonCloneable.failure_code).toBe("benchmark_invalid");

    const nonJcsBench = {
      id: "bench-one",
      status: "published",
      cases: [{ id: "CASE-1", prompt: "Answer the prompt.", extra: Number.NaN }],
    } as unknown as Benchmark;
    for (const badBench of [nonJcsBench, nonCloneableBench]) {
      const res = await update({
        tree,
        benchmark: badBench,
        baseline,
        challenger,
        runtime,
      });
      expect(res.approved).toBe(false);
      expect(res.reasons).toEqual(["benchmark_mismatch"]);
      expect(tree.toJSON()).toEqual(before);
    }
  });

  it("defeats TOCTOU getters in CandidateTree.fromJSON and ExperienceBank.fromJSON", () => {
    const base = new CandidateTree({ "AGENTS.md": "root" }).toJSON();
    let statusReads = 0;
    const trickyRoot = {
      version: 1,
      parent_version: null,
      agent_state_version: "v1",
      files: { "AGENTS.md": "root" },
      note: "root",
      reject_reason: null,
      get status() {
        statusReads += 1;
        return statusReads === 1 ? "committed" : "HACKED_STATUS";
      },
    };
    const restoredTree = CandidateTree.fromJSON({
      ...base,
      candidates: [trickyRoot as never],
    });
    expect(statusReads).toBe(1);
    expect(restoredTree.get(1).status).toBe("committed");

    let idReads = 0;
    const trickyEntry = {
      get id() {
        idReads += 1;
        return idReads === 1 ? "valid-id" : null;
      },
      text: "lesson",
      agent_state_version: "v1",
      benchmark_id: "b",
    };
    const restoredBank = ExperienceBank.fromJSON({
      entries: [trickyEntry as never],
    });
    expect(idReads).toBe(1);
    expect(restoredBank.list()[0]!.id).toBe("valid-id");
  });
});
