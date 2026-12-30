"""True bidirectional Python <-> TS JSON replay for RSI evaluation records and update().

- Given a single-case 3-run evaluation with scores [42.1, 63.6, 68.6] where only input
  tokens drop from 2 to 1 per run, When Python and TS each generate real JSON records and
  swap them in both directions (Python -> TS and TS -> Python), Then both directions match
  local Pareto promotion and seal the exact same VerificationProof and proof_sha256.
- Given boundary score distributions (zero variance, extreme spread, multi-case decimals),
  When records cross between Python and TS as JSON, Then both directions promote identically.
- Given a 1-ULP tampered stddev (including the legacy libm pow value 11.496376240653687),
  mean, min, max, or resealed score, When replayed locally or cross-SDK, Then both SDKs
  refuse with inconsistent_evidence without mutating the tree (no loose tolerance).
- Given a judge failure from the other SDK, when its peer has malformed evidence, then
  pending and promoted challengers survive unchanged. Valid failures still retire non-root versions.
- Given a failed record with invalid failed_runs (case_id "missing", run_index 3), When
  replayed across SDKs, Then both sides refuse with incomplete_matrix without rejecting the
  challenger; a legitimate failed record rejects the challenger identically on both sides.
- Given a TS evaluate(opts) call where opts.benchmark is deleted before await, When the
  resulting baseline record is replayed alongside promoted v2 in Python and TS update(),
  Then all 3 rounds ran and both SDKs preserve v2 without reverting to v1.
- Given invalid/unhashable task IDs (including id: [], id: {}, 123, null, "", duplicates,
  non-dict tasks) and benchmark shapes, When evaluated in Python and TS, Then both return
  identical structured benchmark_invalid records with zero rollout calls (and agree on "   ").
- Given promoted v2 (v1=60, v2=80, 2 runs), When Python-generated concurrency=0 (invalid_request),
  stripped evaluation_failed (failed_runs=[]), and non-evaluation failure records are replayed
  in Python and TS update(), Then both SDKs refuse with incomplete_matrix and preserve v2;
  a genuine evaluation_failed record with intact failed_runs still retires v2 identically.
"""

import json
import os
import shutil
import subprocess
import unittest
from copy import deepcopy
from pathlib import Path

from rsi_simple import (
    CandidateTree,
    evaluate,
    evaluation_id,
    update,
    verify_proof_integrity,
)

DIST_INDEX = Path(__file__).resolve().parents[2] / "dist" / "index.js"
NODE_BIN = os.environ.get("NODE") or shutil.which("node") or "node"
RUNTIME = {"provider": "mock", "model_id": "cross-sdk-model"}

NODE_BRIDGE = r"""
import fs from "node:fs";
import { pathToFileURL } from "node:url";

const distPath = process.argv[1];
const rsi = await import(pathToFileURL(distPath).href);
const payload = JSON.parse(fs.readFileSync(0, "utf8"));
const { action, benchmark, runtime, gate_policy } = payload;

if (action === "evaluate_pair") {
  const tree = new rsi.CandidateTree(payload.root_files);
  const v2 = tree.commit(1, payload.challenger_files);
  const runs = payload.runs_per_case;
  const makeRollout = (inTokens) => ({
    async run() {
      return {
        output: "ok",
        cost_usd: 0.01,
        duration_ms: 10,
        tokens: { input: inTokens, output: 1 },
      };
    },
  });
  const makeJudge = (scoreMap) => ({
    async judge({ case_id, run_index }) {
      return { score: scoreMap[case_id][run_index] };
    },
  });
  const baseline = await rsi.evaluate({
    benchmark,
    candidate: tree.get(1),
    rollout: makeRollout(payload.baseline_input_tokens),
    evaluator: makeJudge(payload.baseline_scores),
    runs_per_case: runs,
    concurrency: 1,
  });
  const challenger = await rsi.evaluate({
    benchmark,
    candidate: v2,
    rollout: makeRollout(payload.challenger_input_tokens),
    evaluator: makeJudge(payload.challenger_scores),
    runs_per_case: runs,
    concurrency: 1,
  });
  const treeJson = tree.toJSON();
  const localTree = rsi.CandidateTree.fromJSON(treeJson);
  const localResult = await rsi.update({
    tree: localTree,
    benchmark,
    baseline,
    challenger,
    runtime,
    gate_policy,
  });
  process.stdout.write(JSON.stringify({
    tree_json: treeJson,
    baseline,
    challenger,
    local_result: localResult,
    local_tree_after: localTree.toJSON(),
  }));
} else if (action === "update") {
  const tree = rsi.CandidateTree.fromJSON(payload.tree_json);
  const result = await rsi.update({
    tree,
    benchmark,
    baseline: payload.baseline,
    challenger: payload.challenger,
    runtime,
    gate_policy,
  });
  process.stdout.write(JSON.stringify({ result, tree_after: tree.toJSON() }));
} else if (action === "batch_update") {
  const out = [];
  for (const item of payload.items) {
    const tree = rsi.CandidateTree.fromJSON(item.tree_json);
    const result = await rsi.update({
      tree,
      benchmark,
      baseline: item.baseline,
      challenger: item.challenger,
      runtime,
      gate_policy,
    });
    out.push({ result, tree_after: tree.toJSON() });
  }
  process.stdout.write(JSON.stringify(out));
} else if (action === "evaluate_delete_benchmark") {
  const tree = rsi.CandidateTree.fromJSON(payload.tree_json);
  let calls = 0;
  const opts = {
    benchmark,
    candidate: tree.get(1),
    rollout: {
      async run({ files }) {
        calls += 1;
        return {
          output: files["AGENTS.md"],
          cost_usd: 0.01,
          duration_ms: 10,
          tokens: { input: 1, output: 1 },
        };
      },
    },
    evaluator: {
      async judge({ output }) {
        return { score: output === "v2" ? 90 : 50 };
      },
    },
    runs_per_case: payload.runs_per_case,
    concurrency: 1,
  };
  const pending = rsi.evaluate(opts);
  delete opts.benchmark;
  const record = await pending;
  process.stdout.write(JSON.stringify({ record, rollout_calls: calls }));
} else if (action === "batch_evaluate") {
  const tree = new rsi.CandidateTree(payload.root_files);
  const candidate = tree.get(1);
  const runs = payload.runs_per_case;
  const out = [];
  for (const bench of payload.benchmarks) {
    let calls = 0;
    const record = await rsi.evaluate({
      benchmark: bench,
      candidate,
      rollout: {
        async run() {
          calls += 1;
          return { output: "ok", cost_usd: 0.01, duration_ms: 10, tokens: { input: 1, output: 1 } };
        },
      },
      evaluator: {
        async judge() {
          return { score: 50 };
        },
      },
      runs_per_case: runs,
      concurrency: 1,
    });
    out.push({ record, rollout_calls: calls });
  }
  process.stdout.write(JSON.stringify(out));
} else {
  throw new Error(`unknown action: ${action}`);
}
"""


def call_node(payload: dict):
    proc = subprocess.run(
        [NODE_BIN, "--input-type=module", "-e", NODE_BRIDGE, str(DIST_INDEX)],
        input=json.dumps(payload),
        text=True,
        capture_output=True,
        check=True,
    )
    return json.loads(proc.stdout)


async def py_evaluate_pair(
    *,
    benchmark: dict,
    root_files: dict,
    challenger_files: dict,
    baseline_scores: dict,
    challenger_scores: dict,
    baseline_input_tokens: int,
    challenger_input_tokens: int,
    runs_per_case: int,
    gate_policy: str,
) -> dict:
    tree = CandidateTree(root_files)
    v2 = tree.commit(1, challenger_files)

    def make_rollout(in_tokens):
        class Rollout:
            async def run(self, inp):
                return {
                    "output": "ok",
                    "cost_usd": 0.01,
                    "duration_ms": 10,
                    "tokens": {"input": in_tokens, "output": 1},
                }

        return Rollout()

    def make_judge(score_map):
        class Judge:
            async def judge(self, inp):
                return {"score": score_map[inp["case_id"]][inp["run_index"]]}

        return Judge()

    baseline = await evaluate(
        benchmark,
        tree.get(1),
        make_rollout(baseline_input_tokens),
        make_judge(baseline_scores),
        runs_per_case=runs_per_case,
        concurrency=1,
    )
    challenger = await evaluate(
        benchmark,
        v2,
        make_rollout(challenger_input_tokens),
        make_judge(challenger_scores),
        runs_per_case=runs_per_case,
        concurrency=1,
    )
    tree_json = tree.to_json()
    local_tree = CandidateTree.from_json(tree_json)
    local_result = await update(
        local_tree, benchmark, baseline, challenger, RUNTIME, gate_policy=gate_policy
    )
    return {
        "tree_json": tree_json,
        "baseline": baseline,
        "challenger": challenger,
        "local_result": local_result,
        "local_tree_after": local_tree.to_json(),
    }


@unittest.skipUnless(shutil.which(NODE_BIN) and DIST_INDEX.is_file(), "requires Node and a built @prismshadow/rsi")
class TestCrossSdkReplay(unittest.IsolatedAsyncioTestCase):
    async def test_bidirectional_pareto_replay_for_42_1_63_6_68_6(self):
        benchmark = {
            "id": "bench-stddev-parity",
            "status": "published",
            "cases": [{"id": "CASE-1", "prompt": "Solve the task."}],
        }
        scores = {"CASE-1": [42.1, 63.6, 68.6]}
        root_files = {"AGENTS.md": "baseline"}
        challenger_files = {"AGENTS.md": "challenger"}

        py = await py_evaluate_pair(
            benchmark=benchmark,
            root_files=root_files,
            challenger_files=challenger_files,
            baseline_scores=scores,
            challenger_scores=scores,
            baseline_input_tokens=2,
            challenger_input_tokens=1,
            runs_per_case=3,
            gate_policy="pareto",
        )
        ts = call_node(
            {
                "action": "evaluate_pair",
                "benchmark": benchmark,
                "root_files": root_files,
                "challenger_files": challenger_files,
                "baseline_scores": scores,
                "challenger_scores": scores,
                "baseline_input_tokens": 2,
                "challenger_input_tokens": 1,
                "runs_per_case": 3,
                "runtime": RUNTIME,
                "gate_policy": "pareto",
            }
        )

        self.assertTrue(py["local_result"]["approved"])
        self.assertTrue(ts["local_result"]["approved"])
        self.assertEqual(py["challenger"]["per_case"][0]["stddev"], 11.496376240653689)
        self.assertEqual(ts["challenger"]["per_case"][0]["stddev"], 11.496376240653689)
        self.assertEqual(py["baseline"]["evaluation_id"], ts["baseline"]["evaluation_id"])
        self.assertEqual(py["challenger"]["evaluation_id"], ts["challenger"]["evaluation_id"])
        self.assertEqual(py["local_result"]["proof"], ts["local_result"]["proof"])
        self.assertTrue(verify_proof_integrity(py["local_result"]["proof"]))

        # TS -> Python replay (challenger-only and both records)
        for label, base_rec, chal_rec in (
            ("challenger-only", py["baseline"], json.loads(json.dumps(ts["challenger"]))),
            (
                "both-records",
                json.loads(json.dumps(ts["baseline"])),
                json.loads(json.dumps(ts["challenger"])),
            ),
        ):
            with self.subTest(direction="TS->Python", mode=label):
                replay_tree = CandidateTree.from_json(py["tree_json"])
                replay = await update(
                    replay_tree, benchmark, base_rec, chal_rec, RUNTIME, gate_policy="pareto"
                )
                self.assertTrue(replay["approved"])
                self.assertEqual(replay["reasons"], [])
                self.assertEqual(replay["proof"], py["local_result"]["proof"])
                self.assertEqual(replay_tree.to_json(), py["local_tree_after"])

        # Python -> TS replay (challenger-only and both records)
        py_to_ts_replays = call_node(
            {
                "action": "batch_update",
                "benchmark": benchmark,
                "items": [
                    {
                        "tree_json": ts["tree_json"],
                        "baseline": ts["baseline"],
                        "challenger": json.loads(json.dumps(py["challenger"])),
                    },
                    {
                        "tree_json": ts["tree_json"],
                        "baseline": json.loads(json.dumps(py["baseline"])),
                        "challenger": json.loads(json.dumps(py["challenger"])),
                    },
                ],
                "runtime": RUNTIME,
                "gate_policy": "pareto",
            }
        )
        for label, replay in zip(("challenger-only", "both-records"), py_to_ts_replays):
            with self.subTest(direction="Python->TS", mode=label):
                self.assertTrue(replay["result"]["approved"])
                self.assertEqual(replay["result"]["reasons"], [])
                self.assertEqual(replay["result"]["proof"], ts["local_result"]["proof"])
                self.assertEqual(replay["tree_after"], ts["local_tree_after"])

    async def test_boundary_score_distributions_replay_both_directions(self):
        scenarios = [
            {
                "name": "zero-variance-0-and-100",
                "benchmark": {
                    "id": "bench-zero-var",
                    "status": "published",
                    "cases": [
                        {"id": "C1", "prompt": "p1"},
                        {"id": "C2", "prompt": "p2"},
                    ],
                },
                "runs_per_case": 3,
                "baseline_scores": {"C1": [0, 0, 0], "C2": [100, 100, 100]},
                "challenger_scores": {"C1": [0, 0, 0], "C2": [100, 100, 100]},
                "baseline_input_tokens": 5,
                "challenger_input_tokens": 3,
                "gate_policy": "pareto",
            },
            {
                "name": "extreme-spread-and-repeating-decimals",
                "benchmark": {
                    "id": "bench-decimals",
                    "status": "published",
                    "cases": [
                        {"id": "C1", "prompt": "p1"},
                        {"id": "C2", "prompt": "p2"},
                        {"id": "C3", "prompt": "p3"},
                    ],
                },
                "runs_per_case": 3,
                "baseline_scores": {
                    "C1": [0, 50, 100],
                    "C2": [0.1, 0.2, 0.3],
                    "C3": [33.33, 66.67, 99.99],
                },
                "challenger_scores": {
                    "C1": [0, 50, 100],
                    "C2": [0.1, 0.2, 0.3],
                    "C3": [33.34, 66.68, 100],
                },
                "baseline_input_tokens": 2,
                "challenger_input_tokens": 2,
                "gate_policy": "score_strict",
            },
        ]
        for s in scenarios:
            with self.subTest(name=s["name"]):
                py = await py_evaluate_pair(
                    benchmark=s["benchmark"],
                    root_files={"AGENTS.md": "a"},
                    challenger_files={"AGENTS.md": "b"},
                    baseline_scores=s["baseline_scores"],
                    challenger_scores=s["challenger_scores"],
                    baseline_input_tokens=s["baseline_input_tokens"],
                    challenger_input_tokens=s["challenger_input_tokens"],
                    runs_per_case=s["runs_per_case"],
                    gate_policy=s["gate_policy"],
                )
                ts = call_node(
                    {
                        "action": "evaluate_pair",
                        "benchmark": s["benchmark"],
                        "root_files": {"AGENTS.md": "a"},
                        "challenger_files": {"AGENTS.md": "b"},
                        "baseline_scores": s["baseline_scores"],
                        "challenger_scores": s["challenger_scores"],
                        "baseline_input_tokens": s["baseline_input_tokens"],
                        "challenger_input_tokens": s["challenger_input_tokens"],
                        "runs_per_case": s["runs_per_case"],
                        "runtime": RUNTIME,
                        "gate_policy": s["gate_policy"],
                    }
                )
                self.assertTrue(py["local_result"]["approved"])
                self.assertTrue(ts["local_result"]["approved"])
                self.assertEqual(py["local_result"]["proof"], ts["local_result"]["proof"])

                ts_to_py_tree = CandidateTree.from_json(py["tree_json"])
                ts_to_py = await update(
                    ts_to_py_tree,
                    s["benchmark"],
                    py["baseline"],
                    json.loads(json.dumps(ts["challenger"])),
                    RUNTIME,
                    gate_policy=s["gate_policy"],
                )
                self.assertTrue(ts_to_py["approved"])
                self.assertEqual(ts_to_py["proof"], py["local_result"]["proof"])

                py_to_ts = call_node(
                    {
                        "action": "update",
                        "benchmark": s["benchmark"],
                        "tree_json": ts["tree_json"],
                        "baseline": ts["baseline"],
                        "challenger": json.loads(json.dumps(py["challenger"])),
                        "runtime": RUNTIME,
                        "gate_policy": s["gate_policy"],
                    }
                )
                self.assertTrue(py_to_ts["result"]["approved"])
                self.assertEqual(py_to_ts["result"]["proof"], ts["local_result"]["proof"])

    async def test_one_ulp_tampering_refused_both_sides_without_loose_tolerance(self):
        benchmark = {
            "id": "bench-tamper",
            "status": "published",
            "cases": [{"id": "CASE-1", "prompt": "Solve the task."}],
        }
        scores = {"CASE-1": [42.1, 63.6, 68.6]}
        py = await py_evaluate_pair(
            benchmark=benchmark,
            root_files={"AGENTS.md": "a"},
            challenger_files={"AGENTS.md": "b"},
            baseline_scores=scores,
            challenger_scores=scores,
            baseline_input_tokens=2,
            challenger_input_tokens=1,
            runs_per_case=3,
            gate_policy="pareto",
        )

        resealed_score = deepcopy(py["challenger"])
        resealed_score["metrics"]["score"] = 58.10000000000001
        resealed_score["evaluation_id"] = evaluation_id(
            resealed_score["benchmark_content_sha256"],
            resealed_score["bundle_sha256"],
            resealed_score["agent_state_version"],
            resealed_score["runs_per_case"],
            resealed_score["metrics"],
        )

        def with_case(field, val):
            rec = deepcopy(py["challenger"])
            rec["per_case"][0][field] = val
            return rec

        tampered_records = [
            ("stddev -1 ULP (old libm pow value)", with_case("stddev", 11.496376240653687)),
            ("stddev +1 ULP", with_case("stddev", 11.49637624065369)),
            ("mean +1e-14", with_case("mean", 58.10000000000001)),
            ("min +1e-14", with_case("min", 42.10000000000001)),
            ("max -1 ULP", with_case("max", 68.59999999999998)),
            ("resealed metrics.score +1e-14", resealed_score),
        ]

        for label, tampered in tampered_records:
            with self.subTest(sdk="Python", label=label):
                py_tree = CandidateTree.from_json(py["tree_json"])
                py_res = await update(
                    py_tree, benchmark, py["baseline"], tampered, RUNTIME, gate_policy="pareto"
                )
                self.assertFalse(py_res["approved"])
                self.assertEqual(py_res["reasons"], ["inconsistent_evidence"])
                self.assertEqual(py_tree.to_json(), py["tree_json"])

        ts_results = call_node(
            {
                "action": "batch_update",
                "benchmark": benchmark,
                "items": [
                    {
                        "tree_json": py["tree_json"],
                        "baseline": py["baseline"],
                        "challenger": tampered,
                    }
                    for _, tampered in tampered_records
                ],
                "runtime": RUNTIME,
                "gate_policy": "pareto",
            }
        )
        for (label, _), ts_res in zip(tampered_records, ts_results):
            with self.subTest(sdk="TS", label=label):
                self.assertFalse(ts_res["result"]["approved"])
                self.assertEqual(ts_res["result"]["reasons"], ["inconsistent_evidence"])
                self.assertEqual(ts_res["tree_after"], py["tree_json"])

    async def test_ts_judge_failure_cannot_mask_invalid_evidence_or_retire_v2(self):
        benchmark = {"id": "B", "status": "published", "cases": [{"id": "a", "prompt": "p"}]}
        scores = {"a": [42.1, 63.6, 68.6]}
        bad_scores = {"a": [42.1, -1, 68.6]}
        options = dict(
            benchmark=benchmark, root_files={"a": "x"}, challenger_files={"a": "y"},
            baseline_input_tokens=2, challenger_input_tokens=1, runs_per_case=3, gate_policy="pareto",
        )
        good = await py_evaluate_pair(**options, baseline_scores=scores, challenger_scores=scores)
        failed = call_node(dict(
            **options, action="evaluate_pair", runtime=RUNTIME,
            baseline_scores=bad_scores, challenger_scores=bad_scores,
        ))
        for side in ("baseline", "challenger"):
            cells = failed[side]["failed_runs"]
            self.assertEqual([(cell["case_id"], cell["run_index"]) for cell in cells], [("a", 1)])

        async def replay(tree, baseline, challenger):
            return await update(tree, benchmark, baseline, challenger, RUNTIME, gate_policy="pareto")

        for current, snapshot in ((1, good["tree_json"]), (2, good["local_tree_after"])):
            before = CandidateTree.from_json(snapshot)
            self.assertEqual(before.current()["version"], current)
            for side in ("baseline", "challenger"):
                complete = good[side]
                entry = complete["per_case"][0]
                missing = dict(complete)
                del missing["per_case"]
                bad_usage = dict(complete["metrics"], tokens={"input": 2, "output": -1})
                variants = [
                    ("evaluation_id_mismatch", dict(complete, evaluation_id="forged")),
                    ("incomplete_evidence", dict(complete, per_case=[])),
                    ("incomplete_evidence", missing),
                    ("inconsistent_evidence", dict(complete, per_case=[dict(entry, stddev=11.496376240653687)])),
                    ("invalid_score", dict(complete, per_case=[dict(entry, scores=[42.1, 101, 68.6])])),
                    ("evaluation_id_mismatch", dict(complete, evaluation_id="forged", per_case=[])),
                    ("invalid_usage", dict(complete, metrics=bad_usage, per_case=[])),
                ]
                for reason, broken in variants:
                    with self.subTest(current=current, side=side, reason=reason):
                        tree = CandidateTree.from_json(snapshot)
                        result = await replay(
                            tree, broken if side == "baseline" else failed["baseline"],
                            broken if side == "challenger" else failed["challenger"],
                        )
                        self.assertEqual(result, dict(approved=False, proof=None, reasons=[reason], regressions=[]))
                        persisted = json.dumps(tree.to_json())
                        self.assertEqual(persisted, json.dumps(snapshot))
                        for view in (tree, CandidateTree.from_json(json.loads(persisted))):
                            self.assertEqual(view.get(2), before.get(2))
                            self.assertEqual(view.current(), before.current())
                            self.assertEqual(view.to_json(), snapshot)

            for baseline, challenger in (
                (good["baseline"], failed["challenger"]),
                (failed["baseline"], good["challenger"]),
                (failed["baseline"], failed["challenger"]),
            ):
                tree = CandidateTree.from_json(snapshot)
                self.assertEqual((await replay(tree, baseline, challenger))["reasons"], ["incomplete_matrix"])
                self.assertEqual(tree.get(2)["status"], "rejected")
                self.assertEqual(tree.get(2)["reject_reason"], "incomplete_matrix")
                self.assertEqual(tree.current()["version"], 1)
            tree = CandidateTree.from_json(snapshot)
            result = await replay(tree, good["challenger"], failed["baseline"])
            self.assertEqual(result["reasons"], ["incomplete_matrix"])
            self.assertEqual(tree.to_json(), snapshot)

    async def test_invalid_failed_runs_missing_3_preserves_state_while_valid_failure_rejects(self):
        benchmark = {
            "id": "bench-failed-runs-parity",
            "status": "published",
            "cases": [{"id": "CASE-1", "prompt": "Solve the task."}],
        }
        scores = {"CASE-1": [42.1, 63.6, 68.6]}
        py = await py_evaluate_pair(
            benchmark=benchmark,
            root_files={"AGENTS.md": "a"},
            challenger_files={"AGENTS.md": "b"},
            baseline_scores=scores,
            challenger_scores=scores,
            baseline_input_tokens=2,
            challenger_input_tokens=1,
            runs_per_case=3,
            gate_policy="pareto",
        )

        invalid_failed = {
            **py["challenger"],
            "evaluation_id": None,
            "metrics": None,
            "per_case": [],
            "failure_code": "evaluation_failed",
            "failed_runs": [
                {
                    "case_id": "missing",
                    "run_index": 3,
                    "failure_code": "evaluation_failed",
                    "reason": "bogus cell",
                }
            ],
        }
        valid_failed = {
            **invalid_failed,
            "failed_runs": [
                {
                    "case_id": "CASE-1",
                    "run_index": 2,
                    "failure_code": "evaluation_failed",
                    "reason": "rollout crashed",
                }
            ],
        }

        py_tree = CandidateTree.from_json(py["tree_json"])
        py_invalid = await update(
            py_tree, benchmark, py["baseline"], invalid_failed, RUNTIME, gate_policy="pareto"
        )
        self.assertFalse(py_invalid["approved"])
        self.assertEqual(py_invalid["reasons"], ["incomplete_matrix"])
        self.assertEqual(py_tree.get(2)["status"], "committed")
        self.assertEqual(py_tree.to_json(), py["tree_json"])

        py_valid_tree = CandidateTree.from_json(py["tree_json"])
        py_valid = await update(
            py_valid_tree, benchmark, py["baseline"], valid_failed, RUNTIME, gate_policy="pareto"
        )
        self.assertFalse(py_valid["approved"])
        self.assertEqual(py_valid["reasons"], ["incomplete_matrix"])
        self.assertEqual(py_valid_tree.get(2)["status"], "rejected")
        self.assertEqual(py_valid_tree.get(2)["reject_reason"], "incomplete_matrix")

        ts_invalid, ts_valid = call_node(
            {
                "action": "batch_update",
                "benchmark": benchmark,
                "items": [
                    {
                        "tree_json": py["tree_json"],
                        "baseline": py["baseline"],
                        "challenger": invalid_failed,
                    },
                    {
                        "tree_json": py["tree_json"],
                        "baseline": py["baseline"],
                        "challenger": valid_failed,
                    },
                ],
                "runtime": RUNTIME,
                "gate_policy": "pareto",
            }
        )
        self.assertFalse(ts_invalid["result"]["approved"])
        self.assertEqual(ts_invalid["result"]["reasons"], ["incomplete_matrix"])
        self.assertEqual(ts_invalid["tree_after"], py["tree_json"])

        self.assertFalse(ts_valid["result"]["approved"])
        self.assertEqual(ts_valid["result"]["reasons"], ["incomplete_matrix"])
        self.assertEqual(ts_valid["tree_after"], py_valid_tree.to_json())

    async def test_ts_delete_opts_benchmark_preserves_promoted_v2_in_python_and_ts(self):
        benchmark = {
            "id": "bench-delete-opt-parity",
            "status": "published",
            "cases": [{"id": "CASE-1", "prompt": "Solve the task."}],
        }
        tree = CandidateTree({"AGENTS.md": "v1"})
        v2 = tree.commit(1, {"AGENTS.md": "v2"})

        class FileRollout:
            async def run(self, inp):
                return {
                    "output": inp["files"]["AGENTS.md"],
                    "cost_usd": 0.01,
                    "duration_ms": 10,
                    "tokens": {"input": 1, "output": 1},
                }

        class ScoreJudge:
            async def judge(self, inp):
                return {"score": 90 if inp["output"] == "v2" else 50}

        control_baseline = await evaluate(
            benchmark, tree.get(1), FileRollout(), ScoreJudge(), runs_per_case=3, concurrency=1
        )
        challenger = await evaluate(
            benchmark, v2, FileRollout(), ScoreJudge(), runs_per_case=3, concurrency=1
        )
        initial = await update(
            tree, benchmark, control_baseline, challenger, RUNTIME, gate_policy="score_strict"
        )
        self.assertTrue(initial["approved"])
        self.assertEqual(tree.current()["version"], 2)
        promoted_tree_json = tree.to_json()

        ts_eval = call_node(
            {
                "action": "evaluate_delete_benchmark",
                "benchmark": benchmark,
                "tree_json": promoted_tree_json,
                "runs_per_case": 3,
            }
        )
        self.assertEqual(ts_eval["rollout_calls"], 3)
        baseline = ts_eval["record"]
        self.assertIsNone(baseline["failure_code"])
        self.assertEqual(baseline["evaluation_id"], control_baseline["evaluation_id"])
        self.assertEqual(baseline["metrics"], control_baseline["metrics"])

        py_tree = CandidateTree.from_json(promoted_tree_json)
        py_result = await update(
            py_tree, benchmark, baseline, challenger, RUNTIME, gate_policy="score_strict"
        )
        self.assertTrue(py_result["approved"])
        self.assertEqual(py_result["reasons"], [])
        self.assertEqual(py_tree.current()["version"], 2)
        self.assertEqual(py_tree.get(2)["status"], "committed")

        ts_update = call_node(
            {
                "action": "update",
                "benchmark": benchmark,
                "tree_json": promoted_tree_json,
                "baseline": baseline,
                "challenger": challenger,
                "runtime": RUNTIME,
                "gate_policy": "score_strict",
            }
        )
        self.assertTrue(ts_update["result"]["approved"])
        self.assertEqual(ts_update["result"]["reasons"], [])
        self.assertEqual(ts_update["result"]["proof"], py_result["proof"])
        self.assertEqual(ts_update["tree_after"]["current_version"], 2)
        self.assertEqual(ts_update["tree_after"], py_tree.to_json())

    async def test_invalid_and_unhashable_task_id_parity_with_ts(self):
        cases = [
            ("list task id", {"id": "B", "status": "published", "cases": [{"id": [], "prompt": "p"}]}, "benchmark_invalid", 0),
            ("dict task id", {"id": "B", "status": "published", "cases": [{"id": {}, "prompt": "p"}]}, "benchmark_invalid", 0),
            ("number task id", {"id": "B", "status": "published", "cases": [{"id": 123, "prompt": "p"}]}, "benchmark_invalid", 0),
            ("bool task id", {"id": "B", "status": "published", "cases": [{"id": True, "prompt": "p"}]}, "benchmark_invalid", 0),
            ("null task id", {"id": "B", "status": "published", "cases": [{"id": None, "prompt": "p"}]}, "benchmark_invalid", 0),
            ("empty task id", {"id": "B", "status": "published", "cases": [{"id": "", "prompt": "p"}]}, "benchmark_invalid", 0),
            (
                "mixed valid and list task id",
                {"id": "B", "status": "published", "cases": [{"id": "C1", "prompt": "a"}, {"id": [], "prompt": "b"}]},
                "benchmark_invalid",
                0,
            ),
            (
                "duplicate task ids",
                {"id": "B", "status": "published", "cases": [{"id": "C1", "prompt": "a"}, {"id": "C1", "prompt": "b"}]},
                "benchmark_invalid",
                0,
            ),
            ("null task entry", {"id": "B", "status": "published", "cases": [None]}, "benchmark_invalid", 0),
            ("list task entry", {"id": "B", "status": "published", "cases": [[]]}, "benchmark_invalid", 0),
            ("str task entry", {"id": "B", "status": "published", "cases": ["C1"]}, "benchmark_invalid", 0),
            ("list benchmark id", {"id": [], "status": "published", "cases": [{"id": "C1", "prompt": "p"}]}, "benchmark_invalid", 0),
            ("null benchmark", None, "benchmark_invalid", 0),
            ("list benchmark", [], "benchmark_invalid", 0),
            ("whitespace-only task id", {"id": "B", "status": "published", "cases": [{"id": "   ", "prompt": "p"}]}, None, 3),
        ]

        root_files = {"AGENTS.md": "v1"}
        tree = CandidateTree(root_files)
        candidate = tree.get(1)
        py_results = []
        for _, bench, _, _ in cases:
            calls = 0

            class R:
                async def run(self, inp):
                    nonlocal calls
                    calls += 1
                    return {"output": "ok", "cost_usd": 0.01, "duration_ms": 10, "tokens": {"input": 1, "output": 1}}

            class J:
                async def judge(self, inp):
                    return {"score": 50}

            rec = await evaluate(bench, candidate, R(), J(), runs_per_case=3, concurrency=1)
            py_results.append({"record": rec, "rollout_calls": calls})

        ts_results = call_node(
            {
                "action": "batch_evaluate",
                "root_files": root_files,
                "benchmarks": [bench for _, bench, _, _ in cases],
                "runs_per_case": 3,
            }
        )

        for i, (label, _, expected_failure, expected_calls) in enumerate(cases):
            with self.subTest(label=label):
                self.assertEqual(py_results[i]["record"]["failure_code"], expected_failure)
                self.assertEqual(py_results[i]["rollout_calls"], expected_calls)
                self.assertEqual(ts_results[i]["record"]["failure_code"], expected_failure)
                self.assertEqual(ts_results[i]["rollout_calls"], expected_calls)
                self.assertEqual(py_results[i]["record"], ts_results[i]["record"])

    async def test_failure_kind_and_empty_failed_runs_preserve_promoted_v2_in_both_sdks(self):
        benchmark = {
            "id": "bench-failure-evidence-parity",
            "status": "published",
            "cases": [{"id": "CASE-1", "prompt": "Solve the task."}],
        }
        tree = CandidateTree({"AGENTS.md": "v1"})
        v1 = tree.get(1)
        v2 = tree.commit(1, {"AGENTS.md": "v2"})

        class OkRollout:
            async def run(self, inp):
                return {
                    "output": "ok",
                    "cost_usd": 0.01,
                    "duration_ms": 10,
                    "tokens": {"input": 1, "output": 1},
                }

        class ScoreJudge:
            def __init__(self, score):
                self._score = score

            async def judge(self, inp):
                return {"score": self._score}

        class ThrowingJudge:
            async def judge(self, inp):
                raise RuntimeError("grader error")

        r1 = await evaluate(benchmark, v1, OkRollout(), ScoreJudge(60), runs_per_case=2, concurrency=1)
        r2 = await evaluate(benchmark, v2, OkRollout(), ScoreJudge(80), runs_per_case=2, concurrency=1)
        promoted = await update(tree, benchmark, r1, r2, RUNTIME, gate_policy="score_strict")
        self.assertTrue(promoted["approved"])
        self.assertEqual(tree.current()["version"], 2)
        promoted_tree_json = tree.to_json()

        bad_req_v1 = await evaluate(
            benchmark, v1, OkRollout(), ScoreJudge(60), runs_per_case=2, concurrency=0
        )
        bad_req_v2 = await evaluate(
            benchmark, v2, OkRollout(), ScoreJudge(80), runs_per_case=2, concurrency=0
        )
        genuine_failed_v1 = await evaluate(
            benchmark, v1, OkRollout(), ThrowingJudge(), runs_per_case=2, concurrency=1
        )
        genuine_failed_v2 = await evaluate(
            benchmark, v2, OkRollout(), ThrowingJudge(), runs_per_case=2, concurrency=1
        )

        preserve_items = [
            ("baseline concurrency=0 (invalid_request)", bad_req_v1, r2),
            ("challenger concurrency=0 (invalid_request)", r1, bad_req_v2),
            ("baseline evaluation_failed with failed_runs=[]", {**genuine_failed_v1, "failed_runs": []}, r2),
            ("challenger evaluation_failed with failed_runs=[]", r1, {**genuine_failed_v2, "failed_runs": []}),
            (
                "baseline version_changed",
                {**genuine_failed_v1, "failure_code": "version_changed", "failed_runs": []},
                r2,
            ),
            (
                "baseline evaluation_failed with invalid_request item",
                {
                    **genuine_failed_v1,
                    "failed_runs": [
                        {
                            "case_id": "CASE-1",
                            "run_index": 0,
                            "failure_code": "invalid_request",
                            "reason": "bad concurrency",
                        }
                    ],
                },
                r2,
            ),
        ]
        retire_items = [
            ("genuine baseline evaluation_failed with intact failed_runs", genuine_failed_v1, r2),
            ("genuine challenger evaluation_failed with intact failed_runs", r1, genuine_failed_v2),
        ]
        all_items = preserve_items + retire_items

        py_outcomes = []
        for _, base, chal in all_items:
            t = CandidateTree.from_json(deepcopy(promoted_tree_json))
            res = await update(t, benchmark, base, chal, RUNTIME, gate_policy="score_strict")
            py_outcomes.append({"result": res, "tree_after": t.to_json()})

        ts_outcomes = call_node(
            {
                "action": "batch_update",
                "benchmark": benchmark,
                "items": [
                    {"tree_json": promoted_tree_json, "baseline": base, "challenger": chal}
                    for _, base, chal in all_items
                ],
                "runtime": RUNTIME,
                "gate_policy": "score_strict",
            }
        )

        expected_res = {"approved": False, "proof": None, "regressions": [], "reasons": ["incomplete_matrix"]}
        for i, (label, _, _) in enumerate(preserve_items):
            with self.subTest(preserve=label):
                self.assertEqual(py_outcomes[i]["result"], expected_res)
                self.assertEqual(py_outcomes[i]["tree_after"], promoted_tree_json)
                self.assertEqual(ts_outcomes[i]["result"], expected_res)
                self.assertEqual(ts_outcomes[i]["tree_after"], promoted_tree_json)

        for j, (label, _, _) in enumerate(retire_items):
            i = len(preserve_items) + j
            with self.subTest(retire=label):
                self.assertEqual(py_outcomes[i]["result"], expected_res)
                self.assertEqual(py_outcomes[i]["tree_after"]["current_version"], 1)
                v2_after = next(c for c in py_outcomes[i]["tree_after"]["candidates"] if c["version"] == 2)
                self.assertEqual(v2_after["status"], "rejected")
                self.assertEqual(v2_after["reject_reason"], "incomplete_matrix")
                self.assertEqual(ts_outcomes[i]["result"], expected_res)
                self.assertEqual(ts_outcomes[i]["tree_after"], py_outcomes[i]["tree_after"])


if __name__ == "__main__":
    unittest.main()
