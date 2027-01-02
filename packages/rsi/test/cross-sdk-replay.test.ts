/**
 * True bidirectional TS <-> Python JSON replay for RSI evaluation records and update().
 *
 * - Given a single-case 3-run evaluation with scores [42.1, 63.6, 68.6] where only input
 *   tokens drop from 2 to 1 per run, When TS and Python each generate real JSON records and
 *   swap them in both directions (TS -> Python and Python -> TS), Then both directions match
 *   local Pareto promotion and seal the exact same VerificationProof and proof_sha256.
 * - Given boundary score distributions (zero variance, extreme spread, multi-case decimals),
 *   When records cross between TS and Python as JSON, Then both directions promote identically.
 * - Given a 1-ULP tampered stddev (including the legacy libm pow value 11.496376240653687),
 *   mean, min, max, or resealed score, When replayed locally or cross-SDK, Then both SDKs
 *   refuse with inconsistent_evidence without mutating the tree (no loose tolerance).
 * - Given a judge failure from the other SDK, when its peer has malformed evidence, then
 *   pending and promoted challengers survive unchanged. Valid failures still retire non-root versions.
 * - Given a failed record with invalid failed_runs (case_id "missing", run_index 3), When
 *   replayed across SDKs, Then both sides refuse with incomplete_matrix without rejecting the
 *   challenger; a legitimate failed record rejects the challenger identically on both sides.
 * - Given a TS evaluate(opts) call where opts.benchmark is deleted before await, When the
 *   resulting baseline record is replayed alongside promoted v2 in both TS and Python update(),
 *   Then all 3 rounds ran and both SDKs preserve v2 without reverting to v1.
 * - Given invalid/unhashable task IDs (including id: [], id: {}, 123, null, "", duplicates,
 *   non-object tasks) and benchmark shapes, When evaluated in TS and Python, Then both return
 *   identical structured benchmark_invalid records with zero rollout calls (and agree on "   ").
 * - Given promoted v2 (v1=60, v2=80, 2 runs), When replayed across TS and Python with a
 *   concurrency=0 (invalid_request) record, a stripped evaluation_failed record (failed_runs=[]),
 *   or non-evaluation failure codes, Then both SDKs refuse with incomplete_matrix and preserve v2;
 *   a genuine evaluation_failed record with intact failed_runs still retires v2 identically.
 */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  CandidateTree,
  evaluate,
  evaluationId,
  update,
  verifyProofIntegrity,
} from "../src/index.js";
import type {
  Benchmark,
  EvaluateOptions,
  EvaluationRecord,
  Runtime,
  UpdateResult,
} from "../src/index.js";

const PYTHON_ROOT = fileURLToPath(new URL("../python", import.meta.url));

function resolvePythonBin(): string {
  const candidates = [
    process.env.PYTHON,
    ...(process.platform === "win32" ? ["python", "python3"] : ["python3", "python"]),
  ].filter((v): v is string => Boolean(v));
  for (const bin of candidates) {
    try {
      const major = execFileSync(bin, ["-c", "import sys; print(sys.version_info[0])"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
      if (major === "3") return bin;
    } catch {
      // Try next candidate.
    }
  }
  throw new Error(`Python 3 interpreter not found (tried: ${candidates.join(", ")})`);
}

const PYTHON_BIN = resolvePythonBin();

interface PythonBridgePayload {
  action: "evaluate_pair" | "update" | "batch_update" | "batch_evaluate";
  benchmark?: Benchmark;
  benchmarks?: unknown[];
  root_files?: Record<string, string>;
  challenger_files?: Record<string, string>;
  baseline_scores?: Record<string, number[]>;
  challenger_scores?: Record<string, number[]>;
  baseline_input_tokens?: number;
  challenger_input_tokens?: number;
  runs_per_case?: number;
  tree_json?: unknown;
  baseline?: EvaluationRecord;
  challenger?: EvaluationRecord;
  items?: Array<{
    tree_json: unknown;
    baseline: EvaluationRecord;
    challenger: EvaluationRecord;
  }>;
  runtime?: Runtime;
  gate_policy?: "score_strict" | "pareto";
}

interface PythonBatchEvaluateItem {
  record: EvaluationRecord;
  rollout_calls: number;
}

interface PythonEvaluatePairResponse {
  tree_json: ReturnType<CandidateTree["toJSON"]>;
  baseline: EvaluationRecord;
  challenger: EvaluationRecord;
  local_result: UpdateResult;
  local_tree_after: ReturnType<CandidateTree["toJSON"]>;
}

interface PythonUpdateResponse {
  result: UpdateResult;
  tree_after: ReturnType<CandidateTree["toJSON"]>;
}

const PYTHON_BRIDGE = `
import asyncio, json, sys
from rsi_simple import CandidateTree, evaluate, update

payload = json.loads(sys.stdin.read())

async def main():
    action = payload["action"]
    benchmark = payload.get("benchmark")
    runtime = payload.get("runtime")
    gate_policy = payload.get("gate_policy")

    if action == "evaluate_pair":
        tree = CandidateTree(payload["root_files"])
        v2 = tree.commit(1, payload["challenger_files"])
        runs = payload["runs_per_case"]

        def make_rollout(in_tokens):
            class R:
                async def run(self, inp):
                    return {
                        "output": "ok",
                        "cost_usd": 0.01,
                        "duration_ms": 10,
                        "tokens": {"input": in_tokens, "output": 1},
                    }
            return R()

        def make_judge(score_map):
            class J:
                async def judge(self, inp):
                    return {"score": score_map[inp["case_id"]][inp["run_index"]]}
            return J()

        baseline = await evaluate(
            benchmark, tree.get(1), make_rollout(payload["baseline_input_tokens"]),
            make_judge(payload["baseline_scores"]), runs_per_case=runs, concurrency=1,
        )
        challenger = await evaluate(
            benchmark, v2, make_rollout(payload["challenger_input_tokens"]),
            make_judge(payload["challenger_scores"]), runs_per_case=runs, concurrency=1,
        )
        tree_before = tree.to_json()
        local_tree = CandidateTree.from_json(tree_before)
        local_result = await update(
            local_tree, benchmark, baseline, challenger, runtime, gate_policy=gate_policy,
        )
        print(json.dumps({
            "tree_json": tree_before,
            "baseline": baseline,
            "challenger": challenger,
            "local_result": local_result,
            "local_tree_after": local_tree.to_json(),
        }))
    elif action == "update":
        tree = CandidateTree.from_json(payload["tree_json"])
        result = await update(
            tree, benchmark, payload["baseline"], payload["challenger"], runtime,
            gate_policy=gate_policy,
        )
        print(json.dumps({"result": result, "tree_after": tree.to_json()}))
    elif action == "batch_update":
        out = []
        for item in payload["items"]:
            tree = CandidateTree.from_json(item["tree_json"])
            result = await update(
                tree, benchmark, item["baseline"], item["challenger"], runtime,
                gate_policy=gate_policy,
            )
            out.append({"result": result, "tree_after": tree.to_json()})
        print(json.dumps(out))
    elif action == "batch_evaluate":
        tree = CandidateTree(payload["root_files"])
        candidate = tree.get(1)
        runs = payload["runs_per_case"]
        out = []
        for bench in payload["benchmarks"]:
            calls = 0

            class R:
                async def run(self, inp):
                    nonlocal calls
                    calls += 1
                    return {
                        "output": "ok",
                        "cost_usd": 0.01,
                        "duration_ms": 10,
                        "tokens": {"input": 1, "output": 1},
                    }

            class J:
                async def judge(self, inp):
                    return {"score": 50}

            record = await evaluate(bench, candidate, R(), J(), runs_per_case=runs, concurrency=1)
            out.append({"record": record, "rollout_calls": calls})
        print(json.dumps(out))
    else:
        raise ValueError(f"unknown action: {action}")

asyncio.run(main())
`;

function callPython<T>(payload: PythonBridgePayload): T {
  const stdout = execFileSync(PYTHON_BIN, ["-c", PYTHON_BRIDGE], {
    input: JSON.stringify(payload),
    encoding: "utf8",
    env: {
      ...process.env,
      PYTHONPATH: process.env.PYTHONPATH
        ? `${PYTHON_ROOT}${path.delimiter}${process.env.PYTHONPATH}`
        : PYTHON_ROOT,
    },
  });
  return JSON.parse(stdout) as T;
}

const RUNTIME: Runtime = { provider: "mock", model_id: "cross-sdk-model" };

async function tsEvaluatePair(opts: {
  benchmark: Benchmark;
  rootFiles: Record<string, string>;
  challengerFiles: Record<string, string>;
  baselineScores: Record<string, number[]>;
  challengerScores: Record<string, number[]>;
  baselineInputTokens: number;
  challengerInputTokens: number;
  runsPerCase: number;
  gatePolicy: "score_strict" | "pareto";
}) {
  const tree = new CandidateTree(opts.rootFiles);
  const v2 = tree.commit(1, opts.challengerFiles);
  const makeRollout = (inputTokens: number) => ({
    async run() {
      return {
        output: "ok",
        cost_usd: 0.01,
        duration_ms: 10,
        tokens: { input: inputTokens, output: 1 },
      };
    },
  });
  const makeJudge = (scoreMap: Record<string, number[]>) => ({
    async judge({ case_id, run_index }: { case_id: string; run_index: number }) {
      return { score: scoreMap[case_id]![run_index]! };
    },
  });
  const baseline = await evaluate({
    benchmark: opts.benchmark,
    candidate: tree.get(1),
    rollout: makeRollout(opts.baselineInputTokens),
    evaluator: makeJudge(opts.baselineScores),
    runs_per_case: opts.runsPerCase,
    concurrency: 1,
  });
  const challenger = await evaluate({
    benchmark: opts.benchmark,
    candidate: v2,
    rollout: makeRollout(opts.challengerInputTokens),
    evaluator: makeJudge(opts.challengerScores),
    runs_per_case: opts.runsPerCase,
    concurrency: 1,
  });
  const treeJson = tree.toJSON();
  const localTree = CandidateTree.fromJSON(treeJson);
  const localResult = await update({
    tree: localTree,
    benchmark: opts.benchmark,
    baseline,
    challenger,
    runtime: RUNTIME,
    gate_policy: opts.gatePolicy,
  });
  return { treeJson, baseline, challenger, localResult, localTreeAfter: localTree.toJSON() };
}

describe("bidirectional TS <-> Python JSON replay", () => {
  it("matches local Pareto promotion in both directions for [42.1, 63.6, 68.6] with input tokens 2 -> 1", async () => {
    const benchmark: Benchmark = {
      id: "bench-stddev-parity",
      status: "published",
      cases: [{ id: "CASE-1", prompt: "Solve the task." }],
    };
    const scores = { "CASE-1": [42.1, 63.6, 68.6] };
    const rootFiles = { "AGENTS.md": "baseline" };
    const challengerFiles = { "AGENTS.md": "challenger" };

    const ts = await tsEvaluatePair({
      benchmark,
      rootFiles,
      challengerFiles,
      baselineScores: scores,
      challengerScores: scores,
      baselineInputTokens: 2,
      challengerInputTokens: 1,
      runsPerCase: 3,
      gatePolicy: "pareto",
    });
    const py = callPython<PythonEvaluatePairResponse>({
      action: "evaluate_pair",
      benchmark,
      root_files: rootFiles,
      challenger_files: challengerFiles,
      baseline_scores: scores,
      challenger_scores: scores,
      baseline_input_tokens: 2,
      challenger_input_tokens: 1,
      runs_per_case: 3,
      runtime: RUNTIME,
      gate_policy: "pareto",
    });

    // Both local promotions approve and produce identical stddev, evaluation IDs, and proof hashes.
    expect(ts.localResult.approved).toBe(true);
    expect(py.local_result.approved).toBe(true);
    expect(ts.challenger.per_case[0]!.stddev).toBe(11.496376240653689);
    expect(py.challenger.per_case[0]!.stddev).toBe(11.496376240653689);
    expect(py.baseline.evaluation_id).toBe(ts.baseline.evaluation_id);
    expect(py.challenger.evaluation_id).toBe(ts.challenger.evaluation_id);
    expect(py.local_result.proof).toEqual(ts.localResult.proof);
    expect(await verifyProofIntegrity(ts.localResult.proof!)).toBe(true);

    // Python -> TS replay: swap only challenger JSON, and swap both JSON records.
    for (const [label, baseRec, chalRec] of [
      ["challenger-only", ts.baseline, JSON.parse(JSON.stringify(py.challenger))],
      [
        "both-records",
        JSON.parse(JSON.stringify(py.baseline)),
        JSON.parse(JSON.stringify(py.challenger)),
      ],
    ] as const) {
      const replayTree = CandidateTree.fromJSON(ts.treeJson);
      const replay = await update({
        tree: replayTree,
        benchmark,
        baseline: baseRec,
        challenger: chalRec,
        runtime: RUNTIME,
        gate_policy: "pareto",
      });
      expect(replay.approved, `Python -> TS (${label})`).toBe(true);
      expect(replay.reasons, `Python -> TS (${label})`).toEqual([]);
      expect(replay.proof, `Python -> TS (${label})`).toEqual(ts.localResult.proof);
      expect(replayTree.toJSON(), `Python -> TS (${label})`).toEqual(ts.localTreeAfter);
    }

    // TS -> Python replay: swap only challenger JSON, and swap both JSON records.
    const tsToPyReplays = callPython<PythonUpdateResponse[]>({
      action: "batch_update",
      benchmark,
      items: [
        {
          tree_json: py.tree_json,
          baseline: py.baseline,
          challenger: JSON.parse(JSON.stringify(ts.challenger)),
        },
        {
          tree_json: py.tree_json,
          baseline: JSON.parse(JSON.stringify(ts.baseline)),
          challenger: JSON.parse(JSON.stringify(ts.challenger)),
        },
      ],
      runtime: RUNTIME,
      gate_policy: "pareto",
    });
    for (const [index, label] of ["challenger-only", "both-records"].entries()) {
      const replay = tsToPyReplays[index]!;
      expect(replay.result.approved, `TS -> Python (${label})`).toBe(true);
      expect(replay.result.reasons, `TS -> Python (${label})`).toEqual([]);
      expect(replay.result.proof, `TS -> Python (${label})`).toEqual(py.local_result.proof);
      expect(replay.tree_after, `TS -> Python (${label})`).toEqual(py.local_tree_after);
    }
  });

  it("matches across boundary score distributions in both TS -> Python and Python -> TS", async () => {
    const scenarios: Array<{
      name: string;
      benchmark: Benchmark;
      runsPerCase: number;
      baselineScores: Record<string, number[]>;
      challengerScores: Record<string, number[]>;
      baselineInputTokens: number;
      challengerInputTokens: number;
      gatePolicy: "score_strict" | "pareto";
    }> = [
      {
        name: "zero-variance-0-and-100",
        benchmark: {
          id: "bench-zero-var",
          status: "published",
          cases: [
            { id: "C1", prompt: "p1" },
            { id: "C2", prompt: "p2" },
          ],
        },
        runsPerCase: 3,
        baselineScores: { C1: [0, 0, 0], C2: [100, 100, 100] },
        challengerScores: { C1: [0, 0, 0], C2: [100, 100, 100] },
        baselineInputTokens: 5,
        challengerInputTokens: 3,
        gatePolicy: "pareto",
      },
      {
        name: "extreme-spread-and-repeating-decimals",
        benchmark: {
          id: "bench-decimals",
          status: "published",
          cases: [
            { id: "C1", prompt: "p1" },
            { id: "C2", prompt: "p2" },
            { id: "C3", prompt: "p3" },
          ],
        },
        runsPerCase: 3,
        baselineScores: {
          C1: [0, 50, 100],
          C2: [0.1, 0.2, 0.3],
          C3: [33.33, 66.67, 99.99],
        },
        challengerScores: {
          C1: [0, 50, 100],
          C2: [0.1, 0.2, 0.3],
          C3: [33.34, 66.68, 100],
        },
        baselineInputTokens: 2,
        challengerInputTokens: 2,
        gatePolicy: "score_strict",
      },
    ];

    for (const s of scenarios) {
      const ts = await tsEvaluatePair({
        benchmark: s.benchmark,
        rootFiles: { "AGENTS.md": "a" },
        challengerFiles: { "AGENTS.md": "b" },
        baselineScores: s.baselineScores,
        challengerScores: s.challengerScores,
        baselineInputTokens: s.baselineInputTokens,
        challengerInputTokens: s.challengerInputTokens,
        runsPerCase: s.runsPerCase,
        gatePolicy: s.gatePolicy,
      });
      const py = callPython<PythonEvaluatePairResponse>({
        action: "evaluate_pair",
        benchmark: s.benchmark,
        root_files: { "AGENTS.md": "a" },
        challenger_files: { "AGENTS.md": "b" },
        baseline_scores: s.baselineScores,
        challenger_scores: s.challengerScores,
        baseline_input_tokens: s.baselineInputTokens,
        challenger_input_tokens: s.challengerInputTokens,
        runs_per_case: s.runsPerCase,
        runtime: RUNTIME,
        gate_policy: s.gatePolicy,
      });

      expect(ts.localResult.approved, s.name).toBe(true);
      expect(py.local_result.approved, s.name).toBe(true);
      expect(py.local_result.proof, s.name).toEqual(ts.localResult.proof);

      const pyToTsTree = CandidateTree.fromJSON(ts.treeJson);
      const pyToTs = await update({
        tree: pyToTsTree,
        benchmark: s.benchmark,
        baseline: ts.baseline,
        challenger: JSON.parse(JSON.stringify(py.challenger)),
        runtime: RUNTIME,
        gate_policy: s.gatePolicy,
      });
      expect(pyToTs.approved, `${s.name} Python -> TS`).toBe(true);
      expect(pyToTs.proof, `${s.name} Python -> TS`).toEqual(ts.localResult.proof);

      const tsToPy = callPython<PythonUpdateResponse>({
        action: "update",
        benchmark: s.benchmark,
        tree_json: py.tree_json,
        baseline: py.baseline,
        challenger: JSON.parse(JSON.stringify(ts.challenger)),
        runtime: RUNTIME,
        gate_policy: s.gatePolicy,
      });
      expect(tsToPy.result.approved, `${s.name} TS -> Python`).toBe(true);
      expect(tsToPy.result.proof, `${s.name} TS -> Python`).toEqual(py.local_result.proof);
    }
  });

  it("refuses 1-ULP stddev/mean/min/max/score tampering in both directions without loose tolerance", async () => {
    const benchmark: Benchmark = {
      id: "bench-tamper",
      status: "published",
      cases: [{ id: "CASE-1", prompt: "Solve the task." }],
    };
    const scores = { "CASE-1": [42.1, 63.6, 68.6] };
    const ts = await tsEvaluatePair({
      benchmark,
      rootFiles: { "AGENTS.md": "a" },
      challengerFiles: { "AGENTS.md": "b" },
      baselineScores: scores,
      challengerScores: scores,
      baselineInputTokens: 2,
      challengerInputTokens: 1,
      runsPerCase: 3,
      gatePolicy: "pareto",
    });

    const resealedScore = structuredClone(ts.challenger);
    resealedScore.metrics!.score = 58.10000000000001;
    resealedScore.evaluation_id = await evaluationId({
      benchmark_content_sha256: resealedScore.benchmark_content_sha256,
      bundle_sha256: resealedScore.bundle_sha256,
      agent_state_version: resealedScore.agent_state_version,
      runs_per_case: resealedScore.runs_per_case,
      metrics: resealedScore.metrics!,
    });

    const tamperedRecords: Array<[string, EvaluationRecord]> = [
      [
        "stddev -1 ULP (old libm pow value)",
        {
          ...structuredClone(ts.challenger),
          per_case: [{ ...ts.challenger.per_case[0]!, stddev: 11.496376240653687 }],
        },
      ],
      [
        "stddev +1 ULP",
        {
          ...structuredClone(ts.challenger),
          per_case: [{ ...ts.challenger.per_case[0]!, stddev: 11.49637624065369 }],
        },
      ],
      [
        "mean +1e-14",
        {
          ...structuredClone(ts.challenger),
          per_case: [{ ...ts.challenger.per_case[0]!, mean: 58.10000000000001 }],
        },
      ],
      [
        "min +1e-14",
        {
          ...structuredClone(ts.challenger),
          per_case: [{ ...ts.challenger.per_case[0]!, min: 42.10000000000001 }],
        },
      ],
      [
        "max -1 ULP",
        {
          ...structuredClone(ts.challenger),
          per_case: [{ ...ts.challenger.per_case[0]!, max: 68.59999999999998 }],
        },
      ],
      ["resealed metrics.score +1e-14", resealedScore],
    ];

    for (const [label, tampered] of tamperedRecords) {
      const tsTree = CandidateTree.fromJSON(ts.treeJson);
      const tsRes = await update({
        tree: tsTree,
        benchmark,
        baseline: ts.baseline,
        challenger: tampered,
        runtime: RUNTIME,
        gate_policy: "pareto",
      });
      expect(tsRes.approved, `TS ${label}`).toBe(false);
      expect(tsRes.reasons, `TS ${label}`).toEqual(["inconsistent_evidence"]);
      expect(tsTree.toJSON(), `TS ${label}`).toEqual(ts.treeJson);
    }

    const pyResults = callPython<PythonUpdateResponse[]>({
      action: "batch_update",
      benchmark,
      items: tamperedRecords.map(([, tampered]) => ({
        tree_json: ts.treeJson,
        baseline: ts.baseline,
        challenger: tampered,
      })),
      runtime: RUNTIME,
      gate_policy: "pareto",
    });
    for (const [index, [label]] of tamperedRecords.entries()) {
      const pyRes = pyResults[index]!;
      expect(pyRes.result.approved, `Python ${label}`).toBe(false);
      expect(pyRes.result.reasons, `Python ${label}`).toEqual(["inconsistent_evidence"]);
      expect(pyRes.tree_after, `Python ${label}`).toEqual(ts.treeJson);
    }
  });

  it("checks all evidence before a Python judge failure can retire pending or promoted v2", async () => {
    const benchmark: Benchmark = {
      id: "B",
      status: "published",
      cases: [{ id: "a", prompt: "p" }],
    };
    const scores = { a: [42.1, 63.6, 68.6] };
    const badScores = { a: [42.1, -1, 68.6] };
    const rootFiles = { a: "x" };
    const challengerFiles = { a: "y" };
    const good = await tsEvaluatePair({
      benchmark,
      rootFiles,
      challengerFiles,
      baselineScores: scores,
      challengerScores: scores,
      baselineInputTokens: 2,
      challengerInputTokens: 1,
      runsPerCase: 3,
      gatePolicy: "pareto",
    });
    const failed = callPython<PythonEvaluatePairResponse>({
      action: "evaluate_pair",
      benchmark,
      root_files: rootFiles,
      challenger_files: challengerFiles,
      baseline_scores: badScores,
      challenger_scores: badScores,
      baseline_input_tokens: 2,
      challenger_input_tokens: 1,
      runs_per_case: 3,
      runtime: RUNTIME,
      gate_policy: "pareto",
    });
    for (const record of [failed.baseline, failed.challenger]) {
      expect(record.failed_runs).toMatchObject([{ case_id: "a", run_index: 1 }]);
    }
    const replay = (
      tree: CandidateTree,
      baseline: EvaluationRecord,
      challenger: EvaluationRecord,
    ) => update({ tree, benchmark, baseline, challenger, runtime: RUNTIME, gate_policy: "pareto" });
    for (const [current, snapshot] of [
      [1, good.treeJson],
      [2, good.localTreeAfter],
    ] as const) {
      const before = CandidateTree.fromJSON(snapshot);
      expect(before.current().version).toBe(current);
      for (const side of ["baseline", "challenger"] as const) {
        const complete = good[side];
        const entry = complete.per_case[0]!;
        const variants: [string, EvaluationRecord][] = [
          ["evaluation_id_mismatch", { ...complete, evaluation_id: "forged" }],
          ["incomplete_evidence", { ...complete, per_case: [] }],
          ["incomplete_evidence", JSON.parse(JSON.stringify({ ...complete, per_case: undefined }))],
          [
            "inconsistent_evidence",
            { ...complete, per_case: [{ ...entry, stddev: 11.496376240653687 }] },
          ],
          ["invalid_score", { ...complete, per_case: [{ ...entry, scores: [42.1, 101, 68.6] }] }],
          ["evaluation_id_mismatch", { ...complete, evaluation_id: "forged", per_case: [] }],
          [
            "invalid_usage",
            {
              ...complete,
              metrics: { ...complete.metrics!, tokens: { input: 2, output: -1 } },
              per_case: [],
            },
          ],
        ];
        for (const [reason, broken] of variants) {
          const tree = CandidateTree.fromJSON(snapshot);
          const result =
            side === "baseline"
              ? await replay(tree, broken, failed.challenger)
              : await replay(tree, failed.baseline, broken);
          expect(result).toEqual({
            approved: false,
            proof: null,
            reasons: [reason],
            regressions: [],
          });
          const persisted = JSON.stringify(tree.toJSON());
          expect(persisted).toBe(JSON.stringify(snapshot));
          for (const view of [tree, CandidateTree.fromJSON(JSON.parse(persisted))]) {
            expect(view.get(2)).toEqual(before.get(2));
            expect(view.current()).toEqual(before.current());
            expect(view.toJSON()).toEqual(snapshot);
          }
        }
      }
      for (const [baseline, challenger] of [
        [good.baseline, failed.challenger],
        [failed.baseline, good.challenger],
        [failed.baseline, failed.challenger],
      ] as const) {
        const tree = CandidateTree.fromJSON(snapshot);
        expect((await replay(tree, baseline, challenger)).reasons).toEqual(["incomplete_matrix"]);
        expect(tree.get(2)).toMatchObject({
          status: "rejected",
          reject_reason: "incomplete_matrix",
        });
        expect(tree.current().version).toBe(1);
      }
      const tree = CandidateTree.fromJSON(snapshot);
      expect((await replay(tree, good.challenger, failed.baseline)).reasons).toEqual([
        "incomplete_matrix",
      ]);
      expect(tree.toJSON()).toEqual(snapshot);
    }
  });

  it("refuses invalid failed_runs (missing/3) without rejecting v2, while valid failures reject v2 on both sides", async () => {
    const benchmark: Benchmark = {
      id: "bench-failed-runs-parity",
      status: "published",
      cases: [{ id: "CASE-1", prompt: "Solve the task." }],
    };
    const scores = { "CASE-1": [42.1, 63.6, 68.6] };
    const ts = await tsEvaluatePair({
      benchmark,
      rootFiles: { "AGENTS.md": "a" },
      challengerFiles: { "AGENTS.md": "b" },
      baselineScores: scores,
      challengerScores: scores,
      baselineInputTokens: 2,
      challengerInputTokens: 1,
      runsPerCase: 3,
      gatePolicy: "pareto",
    });

    const invalidFailedRecord: EvaluationRecord = {
      ...ts.challenger,
      evaluation_id: null,
      metrics: null,
      per_case: [],
      failure_code: "evaluation_failed",
      failed_runs: [
        {
          case_id: "missing",
          run_index: 3,
          failure_code: "evaluation_failed",
          reason: "bogus cell",
        },
      ],
    };
    const validFailedRecord: EvaluationRecord = {
      ...invalidFailedRecord,
      failed_runs: [
        {
          case_id: "CASE-1",
          run_index: 2,
          failure_code: "evaluation_failed",
          reason: "rollout crashed",
        },
      ],
    };

    const tsTree = CandidateTree.fromJSON(ts.treeJson);
    const tsInvalid = await update({
      tree: tsTree,
      benchmark,
      baseline: ts.baseline,
      challenger: invalidFailedRecord,
      runtime: RUNTIME,
      gate_policy: "pareto",
    });
    expect(tsInvalid.approved).toBe(false);
    expect(tsInvalid.reasons).toEqual(["incomplete_matrix"]);
    expect(tsTree.get(2).status).toBe("committed");
    expect(tsTree.toJSON()).toEqual(ts.treeJson);

    const tsValidTree = CandidateTree.fromJSON(ts.treeJson);
    const tsValid = await update({
      tree: tsValidTree,
      benchmark,
      baseline: ts.baseline,
      challenger: validFailedRecord,
      runtime: RUNTIME,
      gate_policy: "pareto",
    });
    expect(tsValid.approved).toBe(false);
    expect(tsValid.reasons).toEqual(["incomplete_matrix"]);
    expect(tsValidTree.get(2).status).toBe("rejected");
    expect(tsValidTree.get(2).reject_reason).toBe("incomplete_matrix");

    const [pyInvalid, pyValid] = callPython<PythonUpdateResponse[]>({
      action: "batch_update",
      benchmark,
      items: [
        { tree_json: ts.treeJson, baseline: ts.baseline, challenger: invalidFailedRecord },
        { tree_json: ts.treeJson, baseline: ts.baseline, challenger: validFailedRecord },
      ],
      runtime: RUNTIME,
      gate_policy: "pareto",
    });
    expect(pyInvalid!.result.approved).toBe(false);
    expect(pyInvalid!.result.reasons).toEqual(["incomplete_matrix"]);
    expect(pyInvalid!.tree_after).toEqual(ts.treeJson);

    expect(pyValid!.result.approved).toBe(false);
    expect(pyValid!.result.reasons).toEqual(["incomplete_matrix"]);
    expect(pyValid!.tree_after).toEqual(tsValidTree.toJSON());
  });

  it("preserves promoted v2 in both TS and Python update() after deleting opts.benchmark before await", async () => {
    const benchmark: Benchmark = {
      id: "bench-delete-opt-parity",
      status: "published",
      cases: [{ id: "CASE-1", prompt: "Solve the task." }],
    };
    const tree = new CandidateTree({ "AGENTS.md": "v1" });
    const v2 = tree.commit(1, { "AGENTS.md": "v2" });
    const makeRollout = (onCall?: () => void) => ({
      async run({ files }: { files: Record<string, string> }) {
        onCall?.();
        return {
          output: files["AGENTS.md"]!,
          cost_usd: 0.01,
          duration_ms: 10,
          tokens: { input: 1, output: 1 },
        };
      },
    });
    const judge = {
      async judge({ output }: { output: string }) {
        return { score: output === "v2" ? 90 : 50 };
      },
    };

    const controlBaseline = await evaluate({
      benchmark,
      candidate: tree.get(1),
      rollout: makeRollout(),
      evaluator: judge,
      runs_per_case: 3,
      concurrency: 1,
    });
    const challenger = await evaluate({
      benchmark,
      candidate: v2,
      rollout: makeRollout(),
      evaluator: judge,
      runs_per_case: 3,
      concurrency: 1,
    });
    const initial = await update({
      tree,
      benchmark,
      baseline: controlBaseline,
      challenger,
      runtime: RUNTIME,
      gate_policy: "score_strict",
    });
    expect(initial.approved).toBe(true);
    expect(tree.current().version).toBe(2);
    const promotedTreeJson = tree.toJSON();

    let calls = 0;
    const opts: Partial<EvaluateOptions> = {
      benchmark,
      candidate: tree.get(1),
      rollout: makeRollout(() => {
        calls += 1;
      }),
      evaluator: judge,
      runs_per_case: 3,
      concurrency: 1,
    };
    const pending = evaluate(opts as EvaluateOptions);
    delete opts.benchmark;
    const baseline = await pending;

    expect(calls).toBe(3);
    expect(baseline.failure_code).toBeNull();
    expect(baseline.evaluation_id).toBe(controlBaseline.evaluation_id);
    expect(baseline.metrics).toEqual(controlBaseline.metrics);

    const tsTree = CandidateTree.fromJSON(promotedTreeJson);
    const tsResult = await update({
      tree: tsTree,
      benchmark,
      baseline,
      challenger,
      runtime: RUNTIME,
      gate_policy: "score_strict",
    });
    expect(tsResult.approved).toBe(true);
    expect(tsResult.reasons).toEqual([]);
    expect(tsTree.current().version).toBe(2);
    expect(tsTree.get(2).status).toBe("committed");

    const pyResult = callPython<PythonUpdateResponse>({
      action: "update",
      benchmark,
      tree_json: promotedTreeJson,
      baseline,
      challenger,
      runtime: RUNTIME,
      gate_policy: "score_strict",
    });
    expect(pyResult.result.approved).toBe(true);
    expect(pyResult.result.reasons).toEqual([]);
    expect(pyResult.result.proof).toEqual(tsResult.proof);
    expect(pyResult.tree_after.current_version).toBe(2);
    expect(pyResult.tree_after).toEqual(tsTree.toJSON());
  });

  it("matches Python evaluate() across invalid/unhashable task IDs and benchmark shapes", async () => {
    const cases: Array<[string, unknown, string | null, number]> = [
      [
        "list task id",
        { id: "B", status: "published", cases: [{ id: [], prompt: "p" }] },
        "benchmark_invalid",
        0,
      ],
      [
        "dict task id",
        { id: "B", status: "published", cases: [{ id: {}, prompt: "p" }] },
        "benchmark_invalid",
        0,
      ],
      [
        "number task id",
        { id: "B", status: "published", cases: [{ id: 123, prompt: "p" }] },
        "benchmark_invalid",
        0,
      ],
      [
        "boolean task id",
        { id: "B", status: "published", cases: [{ id: true, prompt: "p" }] },
        "benchmark_invalid",
        0,
      ],
      [
        "null task id",
        { id: "B", status: "published", cases: [{ id: null, prompt: "p" }] },
        "benchmark_invalid",
        0,
      ],
      [
        "empty task id",
        { id: "B", status: "published", cases: [{ id: "", prompt: "p" }] },
        "benchmark_invalid",
        0,
      ],
      [
        "mixed valid and list task id",
        {
          id: "B",
          status: "published",
          cases: [
            { id: "C1", prompt: "a" },
            { id: [], prompt: "b" },
          ],
        },
        "benchmark_invalid",
        0,
      ],
      [
        "duplicate task ids",
        {
          id: "B",
          status: "published",
          cases: [
            { id: "C1", prompt: "a" },
            { id: "C1", prompt: "b" },
          ],
        },
        "benchmark_invalid",
        0,
      ],
      ["null task entry", { id: "B", status: "published", cases: [null] }, "benchmark_invalid", 0],
      ["list task entry", { id: "B", status: "published", cases: [[]] }, "benchmark_invalid", 0],
      [
        "string task entry",
        { id: "B", status: "published", cases: ["C1"] },
        "benchmark_invalid",
        0,
      ],
      [
        "list benchmark id",
        { id: [], status: "published", cases: [{ id: "C1", prompt: "p" }] },
        "benchmark_invalid",
        0,
      ],
      ["null benchmark", null, "benchmark_invalid", 0],
      ["array benchmark", [], "benchmark_invalid", 0],
      [
        "whitespace-only task id",
        { id: "B", status: "published", cases: [{ id: "   ", prompt: "p" }] },
        null,
        3,
      ],
    ];

    const rootFiles = { "AGENTS.md": "v1" };
    const tree = new CandidateTree(rootFiles);
    const candidate = tree.get(1);
    const tsResults: PythonBatchEvaluateItem[] = [];
    for (const [, bench] of cases) {
      let calls = 0;
      const record = await evaluate({
        benchmark: bench as Benchmark,
        candidate,
        rollout: {
          async run() {
            calls += 1;
            return {
              output: "ok",
              cost_usd: 0.01,
              duration_ms: 10,
              tokens: { input: 1, output: 1 },
            };
          },
        },
        evaluator: {
          async judge() {
            return { score: 50 };
          },
        },
        runs_per_case: 3,
        concurrency: 1,
      });
      tsResults.push({ record: JSON.parse(JSON.stringify(record)), rollout_calls: calls });
    }

    const pyResults = callPython<PythonBatchEvaluateItem[]>({
      action: "batch_evaluate",
      root_files: rootFiles,
      benchmarks: cases.map(([, bench]) => bench),
      runs_per_case: 3,
    });

    for (let i = 0; i < cases.length; i++) {
      const [label, , expectedFailure, expectedCalls] = cases[i]!;
      expect(tsResults[i]!.record.failure_code, `TS ${label}`).toBe(expectedFailure);
      expect(tsResults[i]!.rollout_calls, `TS calls ${label}`).toBe(expectedCalls);
      expect(pyResults[i]!.record.failure_code, `Py ${label}`).toBe(expectedFailure);
      expect(pyResults[i]!.rollout_calls, `Py calls ${label}`).toBe(expectedCalls);
      expect(pyResults[i]!.record, `Parity ${label}`).toEqual(tsResults[i]!.record);
    }
  });

  it("preserves promoted v2 across TS and Python on invalid_request and empty/corrupted failed_runs while genuine evaluation_failed retires v2", async () => {
    const benchmark: Benchmark = {
      id: "bench-failure-evidence-parity",
      status: "published",
      cases: [{ id: "CASE-1", prompt: "Solve the task." }],
    };
    const tree = new CandidateTree({ "AGENTS.md": "v1" });
    const v1 = tree.get(1);
    const v2 = tree.commit(1, { "AGENTS.md": "v2" });
    const rollout = {
      async run() {
        return {
          output: "ok",
          cost_usd: 0.01,
          duration_ms: 10,
          tokens: { input: 1, output: 1 },
        };
      },
    };
    const scoreJudge = (score: number) => ({
      async judge() {
        return { score };
      },
    });
    const throwingJudge = {
      async judge(): Promise<{ score: number }> {
        throw new Error("grader error");
      },
    };

    const r1 = await evaluate({
      benchmark,
      candidate: v1,
      rollout,
      evaluator: scoreJudge(60),
      runs_per_case: 2,
      concurrency: 1,
    });
    const r2 = await evaluate({
      benchmark,
      candidate: v2,
      rollout,
      evaluator: scoreJudge(80),
      runs_per_case: 2,
      concurrency: 1,
    });
    const promoted = await update({
      tree,
      benchmark,
      baseline: r1,
      challenger: r2,
      runtime: RUNTIME,
      gate_policy: "score_strict",
    });
    expect(promoted.approved).toBe(true);
    expect(tree.current().version).toBe(2);
    const promotedTreeJson = tree.toJSON();

    const badReqV1 = await evaluate({
      benchmark,
      candidate: v1,
      rollout,
      evaluator: scoreJudge(60),
      runs_per_case: 2,
      concurrency: 0,
    });
    const badReqV2 = await evaluate({
      benchmark,
      candidate: v2,
      rollout,
      evaluator: scoreJudge(80),
      runs_per_case: 2,
      concurrency: 0,
    });
    const genuineFailedV1 = await evaluate({
      benchmark,
      candidate: v1,
      rollout,
      evaluator: throwingJudge,
      runs_per_case: 2,
      concurrency: 1,
    });
    const genuineFailedV2 = await evaluate({
      benchmark,
      candidate: v2,
      rollout,
      evaluator: throwingJudge,
      runs_per_case: 2,
      concurrency: 1,
    });

    const preserveItems: Array<{
      label: string;
      baseline: EvaluationRecord;
      challenger: EvaluationRecord;
    }> = [
      { label: "baseline concurrency=0 (invalid_request)", baseline: badReqV1, challenger: r2 },
      { label: "challenger concurrency=0 (invalid_request)", baseline: r1, challenger: badReqV2 },
      {
        label: "baseline evaluation_failed with failed_runs=[]",
        baseline: { ...genuineFailedV1, failed_runs: [] },
        challenger: r2,
      },
      {
        label: "challenger evaluation_failed with failed_runs=[]",
        baseline: r1,
        challenger: { ...genuineFailedV2, failed_runs: [] },
      },
      {
        label: "baseline version_changed",
        baseline: { ...genuineFailedV1, failure_code: "version_changed", failed_runs: [] },
        challenger: r2,
      },
      {
        label: "baseline evaluation_failed with invalid_request item",
        baseline: {
          ...genuineFailedV1,
          failed_runs: [
            {
              case_id: "CASE-1",
              run_index: 0,
              failure_code: "invalid_request",
              reason: "bad concurrency",
            },
          ],
        },
        challenger: r2,
      },
    ];

    const retireItems: Array<{
      label: string;
      baseline: EvaluationRecord;
      challenger: EvaluationRecord;
    }> = [
      {
        label: "genuine baseline evaluation_failed with intact failed_runs",
        baseline: genuineFailedV1,
        challenger: r2,
      },
      {
        label: "genuine challenger evaluation_failed with intact failed_runs",
        baseline: r1,
        challenger: genuineFailedV2,
      },
    ];

    const allItems = [...preserveItems, ...retireItems];
    const tsOutcomes: Array<{
      result: UpdateResult;
      tree_after: ReturnType<CandidateTree["toJSON"]>;
    }> = [];
    for (const item of allItems) {
      const t = CandidateTree.fromJSON(promotedTreeJson);
      const res = await update({
        tree: t,
        benchmark,
        baseline: item.baseline,
        challenger: item.challenger,
        runtime: RUNTIME,
        gate_policy: "score_strict",
      });
      tsOutcomes.push({ result: res, tree_after: t.toJSON() });
    }

    const pyOutcomes = callPython<PythonUpdateResponse[]>({
      action: "batch_update",
      benchmark,
      items: allItems.map((item) => ({
        tree_json: promotedTreeJson,
        baseline: item.baseline,
        challenger: item.challenger,
      })),
      runtime: RUNTIME,
      gate_policy: "score_strict",
    });

    for (let i = 0; i < preserveItems.length; i++) {
      const label = preserveItems[i]!.label;
      expect(tsOutcomes[i]!.result, `TS ${label}`).toEqual({
        approved: false,
        proof: null,
        regressions: [],
        reasons: ["incomplete_matrix"],
      });
      expect(tsOutcomes[i]!.tree_after, `TS tree ${label}`).toEqual(promotedTreeJson);
      expect(pyOutcomes[i]!.result, `Py ${label}`).toEqual(tsOutcomes[i]!.result);
      expect(pyOutcomes[i]!.tree_after, `Py tree ${label}`).toEqual(promotedTreeJson);
    }

    for (let j = 0; j < retireItems.length; j++) {
      const i = preserveItems.length + j;
      const label = retireItems[j]!.label;
      expect(tsOutcomes[i]!.result, `TS ${label}`).toEqual({
        approved: false,
        proof: null,
        regressions: [],
        reasons: ["incomplete_matrix"],
      });
      expect(tsOutcomes[i]!.tree_after.current_version, `TS current ${label}`).toBe(1);
      expect(
        tsOutcomes[i]!.tree_after.candidates.find((c) => c.version === 2),
        `TS v2 ${label}`,
      ).toMatchObject({ status: "rejected", reject_reason: "incomplete_matrix" });
      expect(pyOutcomes[i]!.result, `Py ${label}`).toEqual(tsOutcomes[i]!.result);
      expect(pyOutcomes[i]!.tree_after, `Py tree ${label}`).toEqual(tsOutcomes[i]!.tree_after);
    }
  });
});
