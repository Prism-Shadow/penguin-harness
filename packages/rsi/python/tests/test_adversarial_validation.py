"""Adversarial validation, parity, immutability, and state-machine regressions.

- Given negative usage on one rollout that cancels a larger value on another, When evaluate
  runs, Then the negative run fails before grading and voids the matrix so Pareto cannot promote.
- Given None, omitted, boolean, non-finite, string, non-integer token, or overflowing rollout
  usage, When evaluate runs, Then each invalid rollout fails before grading and voids the matrix;
  explicit zero usage remains valid.
- Given tampered records (negative or fractional usage even with resealed IDs, bogus min/max/stddev,
  malformed failed_runs, non-evaluation failure codes, empty failed_runs, duplicate benchmark
  case IDs, empty runtime fields, permuted per_case), When update runs, Then invalid inputs are
  refused without mutating the tree (preserving both pending and promoted versions) while genuine
  evaluation_failed records with intact failed_runs still retire non-root challengers.
- Given explicit None, boolean, NaN, Infinity, non-integer, or non-positive options to run_pool,
  sample, evaluate, opro_search, reflexion_loop, or mulberry32, When invoked, Then invalid inputs
  are rejected before calling any port or mutating state.
- Given Python bool version keys or tampered persistence payloads (cycles, duplicate versions,
  rejected root, float/NaN next_version, mismatched evaluation keys, leading-zero version names,
  invalid bank entries, non-string dict keys in canonicalize, malformed proofs), When called or
  restored, Then invariants hold.
"""

import unittest
from copy import deepcopy

from rsi_simple import (
    CandidateTree,
    ExperienceBank,
    canonicalize,
    evaluate,
    evaluation_id,
    mulberry32,
    opro_search,
    rand_int,
    reflexion_loop,
    run_pool,
    sample,
    update,
    verify_proof_integrity,
)

ONE_CASE = {
    "id": "bench-one",
    "status": "published",
    "cases": [{"id": "CASE-1", "prompt": "Answer the prompt."}],
}

TWO_CASE = {
    "id": "bench-two",
    "status": "published",
    "cases": [
        {"id": "CASE-A", "prompt": "Alpha"},
        {"id": "CASE-B", "prompt": "Beta"},
    ],
}

RUNTIME = {"provider": "mock", "model_id": "test-model"}


class OkRollout:
    def __init__(self, fn=None):
        self._fn = fn
        self.calls = 0

    async def run(self, inp):
        self.calls += 1
        if self._fn is not None:
            return self._fn(inp["run_index"])
        return {
            "output": "ok",
            "cost_usd": 0.01,
            "duration_ms": 10,
            "tokens": {"input": 1, "output": 1},
        }


class FixedJudge:
    def __init__(self, score=80):
        self._score = score
        self.calls = 0

    async def judge(self, inp):
        self.calls += 1
        return {"score": self._score}


class TestPerRolloutUsageValidation(unittest.IsolatedAsyncioTestCase):
    async def test_negative_cancellation_voids_across_all_usage_fields(self):
        scenarios = [
            ("tokens.input", lambda i: {"output": "ok", "cost_usd": 0.01, "duration_ms": 10, "tokens": {"input": -1 if i == 0 else 2, "output": 1}}),
            ("tokens.output", lambda i: {"output": "ok", "cost_usd": 0.01, "duration_ms": 10, "tokens": {"input": 1, "output": -1 if i == 0 else 2}}),
            ("cost_usd", lambda i: {"output": "ok", "cost_usd": -0.01 if i == 0 else 0.02, "duration_ms": 10, "tokens": {"input": 1, "output": 1}}),
            ("duration_ms", lambda i: {"output": "ok", "cost_usd": 0.01, "duration_ms": -5 if i == 0 else 10, "tokens": {"input": 1, "output": 1}}),
        ]
        for name, make in scenarios:
            with self.subTest(name=name):
                tree = CandidateTree({"AGENTS.md": "same"})
                baseline = await evaluate(ONE_CASE, tree.get(1), OkRollout(), FixedJudge(80), runs_per_case=2, concurrency=1)
                v2 = tree.commit(1, {"AGENTS.md": "same"})
                judge = FixedJudge(80)
                challenger = await evaluate(ONE_CASE, v2, OkRollout(make), judge, runs_per_case=2, concurrency=1)
                self.assertEqual(challenger["failure_code"], "evaluation_failed")
                self.assertIsNone(challenger["metrics"])
                self.assertIsNone(challenger["evaluation_id"])
                self.assertEqual([f["run_index"] for f in challenger["failed_runs"]], [0])
                self.assertEqual(judge.calls, 1)

                gated = await update(tree, ONE_CASE, baseline, challenger, RUNTIME, gate_policy="pareto")
                self.assertFalse(gated["approved"])
                self.assertEqual(gated["reasons"], ["incomplete_matrix"])
                self.assertEqual(tree.current()["version"], 1)

    async def test_invalid_usage_types_and_missing_fields_void_without_raising_or_grading(self):
        bad_results = [
            ("cost_usd None", {"output": "ok", "cost_usd": None, "duration_ms": 1, "tokens": {"input": 1, "output": 1}}),
            ("cost_usd omitted", {"output": "ok", "duration_ms": 1, "tokens": {"input": 1, "output": 1}}),
            ("cost_usd NaN", {"output": "ok", "cost_usd": float("nan"), "duration_ms": 1, "tokens": {"input": 1, "output": 1}}),
            ("cost_usd Inf", {"output": "ok", "cost_usd": float("inf"), "duration_ms": 1, "tokens": {"input": 1, "output": 1}}),
            ("cost_usd -Inf", {"output": "ok", "cost_usd": float("-inf"), "duration_ms": 1, "tokens": {"input": 1, "output": 1}}),
            ("cost_usd False", {"output": "ok", "cost_usd": False, "duration_ms": 1, "tokens": {"input": 1, "output": 1}}),
            ("cost_usd True", {"output": "ok", "cost_usd": True, "duration_ms": 1, "tokens": {"input": 1, "output": 1}}),
            ("cost_usd str", {"output": "ok", "cost_usd": "0", "duration_ms": 1, "tokens": {"input": 1, "output": 1}}),
            ("duration_ms None", {"output": "ok", "cost_usd": 0, "duration_ms": None, "tokens": {"input": 1, "output": 1}}),
            ("duration_ms False", {"output": "ok", "cost_usd": 0, "duration_ms": False, "tokens": {"input": 1, "output": 1}}),
            ("tokens None", {"output": "ok", "cost_usd": 0, "duration_ms": 1, "tokens": None}),
            ("tokens list", {"output": "ok", "cost_usd": 0, "duration_ms": 1, "tokens": []}),
            ("tokens.input None", {"output": "ok", "cost_usd": 0, "duration_ms": 1, "tokens": {"input": None, "output": 1}}),
            ("tokens.input float", {"output": "ok", "cost_usd": 0, "duration_ms": 1, "tokens": {"input": 1.5, "output": 1}}),
            ("tokens.output float", {"output": "ok", "cost_usd": 0, "duration_ms": 1, "tokens": {"input": 1, "output": 0.25}}),
            ("tokens.input True", {"output": "ok", "cost_usd": 0, "duration_ms": 1, "tokens": {"input": True, "output": 1}}),
            ("tokens.output str", {"output": "ok", "cost_usd": 0, "duration_ms": 1, "tokens": {"input": 1, "output": "1"}}),
            ("output None", {"output": None, "cost_usd": 0, "duration_ms": 1, "tokens": {"input": 1, "output": 1}}),
            ("result None", None),
        ]
        tree = CandidateTree({"AGENTS.md": "same"})
        for label, payload in bad_results:
            with self.subTest(label=label):
                judge = FixedJudge(80)
                record = await evaluate(ONE_CASE, tree.get(1), OkRollout(lambda _i, p=payload: p), judge, runs_per_case=2)
                self.assertEqual(record["failure_code"], "evaluation_failed")
                self.assertIsNone(record["metrics"])
                self.assertIsNone(record["evaluation_id"])
                self.assertEqual(len(record["failed_runs"]), 2)
                self.assertEqual(judge.calls, 0)

    async def test_explicit_zero_and_float_int_tokens_allowed_and_overflow_voids(self):
        tree = CandidateTree({"AGENTS.md": "same"})
        zero_rec = await evaluate(
            ONE_CASE,
            tree.get(1),
            OkRollout(lambda _i: {"output": "ok", "cost_usd": -0.0, "duration_ms": 0, "tokens": {"input": 2.0, "output": 0}}),
            FixedJudge(80),
            runs_per_case=2,
        )
        self.assertIsNone(zero_rec["failure_code"])
        self.assertEqual(zero_rec["metrics"], {"score": 80, "cost_usd": 0, "duration_ms": 0, "tokens": {"input": 4, "output": 0}})

        overflow = await evaluate(
            ONE_CASE,
            tree.get(1),
            OkRollout(lambda _i: {"output": "ok", "cost_usd": 1e308, "duration_ms": 1, "tokens": {"input": 1, "output": 1}}),
            FixedJudge(80),
            runs_per_case=2,
        )
        self.assertEqual(overflow["failure_code"], "evaluation_failed")
        self.assertIsNone(overflow["metrics"])
        self.assertIsNone(overflow["evaluation_id"])


class TestGateHardening(unittest.IsolatedAsyncioTestCase):
    async def test_malformed_failed_runs_do_not_consume_challenger(self):
        tree = CandidateTree({"AGENTS.md": "base"})
        baseline = await evaluate(ONE_CASE, tree.get(1), OkRollout(), FixedJudge(50), runs_per_case=2)
        v2 = tree.commit(1, {"AGENTS.md": "better"})
        good = await evaluate(ONE_CASE, v2, OkRollout(), FixedJudge(90), runs_per_case=2)
        before = tree.to_json()

        for bad_runs in (
            [None],
            ["junk"],
            [{"case_id": "", "run_index": 0, "failure_code": "evaluation_failed", "reason": "x"}],
            [{"case_id": "CASE-1", "run_index": -1, "failure_code": "evaluation_failed", "reason": "x"}],
            [{"case_id": "CASE-1", "run_index": 0, "failure_code": "bogus", "reason": "x"}],
            [{"case_id": "CASE-1", "run_index": 0, "failure_code": "evaluation_failed", "reason": None}],
        ):
            malformed = {
                **good,
                "evaluation_id": None,
                "metrics": None,
                "per_case": [],
                "failure_code": "evaluation_failed",
                "failed_runs": bad_runs,
            }
            res = await update(tree, ONE_CASE, baseline, malformed, RUNTIME)
            self.assertFalse(res["approved"])
            self.assertEqual(res["reasons"], ["incomplete_matrix"])
            self.assertEqual(tree.to_json(), before)

        retry = await update(tree, ONE_CASE, baseline, good, RUNTIME)
        self.assertTrue(retry["approved"])

    async def test_failed_runs_case_id_run_index_bounds_and_uniqueness(self):
        scores = [42.1, 63.6, 68.6]

        class ScoreJudge:
            async def judge(self, inp):
                return {"score": scores[inp["run_index"]]}

        tree = CandidateTree({"AGENTS.md": "base"})
        baseline = await evaluate(
            ONE_CASE,
            tree.get(1),
            OkRollout(lambda _i: {"output": "ok", "cost_usd": 0.01, "duration_ms": 10, "tokens": {"input": 2, "output": 1}}),
            ScoreJudge(),
            runs_per_case=3,
            concurrency=1,
        )
        v2 = tree.commit(1, {"AGENTS.md": "better"})
        good = await evaluate(
            ONE_CASE,
            v2,
            OkRollout(lambda _i: {"output": "ok", "cost_usd": 0.01, "duration_ms": 10, "tokens": {"input": 1, "output": 1}}),
            ScoreJudge(),
            runs_per_case=3,
            concurrency=1,
        )
        before = tree.to_json()

        invalid_cases = [
            ("missing case and run_index 3", [{"case_id": "missing", "run_index": 3, "failure_code": "evaluation_failed", "reason": "x"}]),
            ("valid case with run_index == runs_per_case", [{"case_id": "CASE-1", "run_index": 3, "failure_code": "evaluation_failed", "reason": "x"}]),
            ("valid case with run_index > runs_per_case", [{"case_id": "CASE-1", "run_index": 9, "failure_code": "evaluation_failed", "reason": "x"}]),
            ("unknown case with valid run_index", [{"case_id": "missing", "run_index": 0, "failure_code": "evaluation_failed", "reason": "x"}]),
            ("non-string case_id", [{"case_id": 123, "run_index": 0, "failure_code": "evaluation_failed", "reason": "x"}]),
            ("negative run_index", [{"case_id": "CASE-1", "run_index": -1, "failure_code": "evaluation_failed", "reason": "x"}]),
            ("missing run_index", [{"case_id": "CASE-1", "failure_code": "evaluation_failed", "reason": "x"}]),
            ("missing case_id", [{"run_index": 0, "failure_code": "evaluation_failed", "reason": "x"}]),
            ("fractional run_index", [{"case_id": "CASE-1", "run_index": 1.5, "failure_code": "evaluation_failed", "reason": "x"}]),
            ("bool run_index True", [{"case_id": "CASE-1", "run_index": True, "failure_code": "evaluation_failed", "reason": "x"}]),
            ("bool run_index False", [{"case_id": "CASE-1", "run_index": False, "failure_code": "evaluation_failed", "reason": "x"}]),
            ("str run_index", [{"case_id": "CASE-1", "run_index": "0", "failure_code": "evaluation_failed", "reason": "x"}]),
            ("NaN run_index", [{"case_id": "CASE-1", "run_index": float("nan"), "failure_code": "evaluation_failed", "reason": "x"}]),
            ("Inf run_index", [{"case_id": "CASE-1", "run_index": float("inf"), "failure_code": "evaluation_failed", "reason": "x"}]),
            (
                "mixed valid and unknown case",
                [
                    {"case_id": "CASE-1", "run_index": 0, "failure_code": "evaluation_failed", "reason": "ok"},
                    {"case_id": "missing", "run_index": 1, "failure_code": "evaluation_failed", "reason": "bad"},
                ],
            ),
            (
                "mixed valid and out-of-range run_index",
                [
                    {"case_id": "CASE-1", "run_index": 0, "failure_code": "evaluation_failed", "reason": "ok"},
                    {"case_id": "CASE-1", "run_index": 3, "failure_code": "evaluation_failed", "reason": "bad"},
                ],
            ),
            (
                "duplicate (case_id, run_index) int",
                [
                    {"case_id": "CASE-1", "run_index": 1, "failure_code": "evaluation_failed", "reason": "first"},
                    {"case_id": "CASE-1", "run_index": 1, "failure_code": "evaluation_failed", "reason": "dup"},
                ],
            ),
            (
                "duplicate (case_id, run_index) int and float",
                [
                    {"case_id": "CASE-1", "run_index": 1, "failure_code": "evaluation_failed", "reason": "first"},
                    {"case_id": "CASE-1", "run_index": 1.0, "failure_code": "evaluation_failed", "reason": "dup"},
                ],
            ),
        ]

        for label, bad_runs in invalid_cases:
            for side in ("challenger", "baseline"):
                with self.subTest(side=side, label=label):
                    invalid_record = {
                        **(good if side == "challenger" else baseline),
                        "evaluation_id": None,
                        "metrics": None,
                        "per_case": [],
                        "failure_code": "evaluation_failed",
                        "failed_runs": bad_runs,
                    }
                    res = await update(
                        tree,
                        ONE_CASE,
                        invalid_record if side == "baseline" else baseline,
                        invalid_record if side == "challenger" else good,
                        RUNTIME,
                        gate_policy="pareto",
                    )
                    self.assertFalse(res["approved"])
                    self.assertEqual(res["reasons"], ["incomplete_matrix"])
                    self.assertEqual(tree.get(2)["status"], "committed")
                    self.assertIsNone(tree.get(2)["reject_reason"])
                    self.assertEqual(tree.current()["version"], 1)
                    self.assertEqual(tree.to_json(), before)

        # Usage validation on complete records remains enforced without mutating state.
        bad_usage = deepcopy(good)
        bad_usage["metrics"]["tokens"]["input"] = -1
        bad_usage["evaluation_id"] = evaluation_id(
            bad_usage["benchmark_content_sha256"],
            bad_usage["bundle_sha256"],
            bad_usage["agent_state_version"],
            bad_usage["runs_per_case"],
            bad_usage["metrics"],
        )
        usage_res = await update(tree, ONE_CASE, baseline, bad_usage, RUNTIME, gate_policy="pareto")
        self.assertFalse(usage_res["approved"])
        self.assertEqual(usage_res["reasons"], ["invalid_usage"])
        self.assertEqual(tree.to_json(), before)

        # Persisted tree round-trip still accepts the real challenger.
        retry_tree = CandidateTree.from_json(deepcopy(before))
        retry = await update(retry_tree, ONE_CASE, baseline, good, RUNTIME, gate_policy="pareto")
        self.assertTrue(retry["approved"])
        self.assertEqual(retry_tree.current()["version"], 2)

        # Legitimate failed evaluation still rejects v2.
        legit_failure = {
            **good,
            "evaluation_id": None,
            "metrics": None,
            "per_case": [],
            "failure_code": "evaluation_failed",
            "failed_runs": [
                {"case_id": "CASE-1", "run_index": 0, "failure_code": "evaluation_failed", "reason": "r0"},
                {"case_id": "CASE-1", "run_index": 2, "failure_code": "evaluation_failed", "reason": "r2"},
            ],
        }
        legit_res = await update(tree, ONE_CASE, baseline, legit_failure, RUNTIME, gate_policy="pareto")
        self.assertFalse(legit_res["approved"])
        self.assertEqual(legit_res["reasons"], ["incomplete_matrix"])
        self.assertEqual(tree.get(2)["status"], "rejected")
        self.assertEqual(tree.get(2)["reject_reason"], "incomplete_matrix")
        self.assertEqual(tree.current()["version"], 1)

    async def test_non_evaluation_failures_and_empty_failed_runs_preserve_v2_while_genuine_failure_retires(self):
        tree = CandidateTree({"AGENTS.md": "v1"})
        v1 = tree.get(1)
        v2 = tree.commit(1, {"AGENTS.md": "v2"})
        baseline = await evaluate(ONE_CASE, v1, OkRollout(), FixedJudge(60), runs_per_case=2)
        challenger = await evaluate(ONE_CASE, v2, OkRollout(), FixedJudge(80), runs_per_case=2)
        pending_snapshot = tree.to_json()

        promoted = await update(tree, ONE_CASE, baseline, challenger, RUNTIME)
        self.assertTrue(promoted["approved"])
        self.assertEqual(tree.current()["version"], 2)
        promoted_snapshot = tree.to_json()

        class ThrowingJudge:
            async def judge(self, inp):
                raise RuntimeError("grader crashed")

        async def make_variants(candidate):
            invalid_req_concurrency = await evaluate(
                ONE_CASE, candidate, OkRollout(), FixedJudge(60), runs_per_case=2, concurrency=0
            )
            self.assertEqual(invalid_req_concurrency["failure_code"], "invalid_request")
            self.assertEqual(invalid_req_concurrency["failed_runs"], [])

            invalid_req_empty_bundle = await evaluate(
                ONE_CASE, candidate, OkRollout(), FixedJudge(60), runs_per_case=2, bundle_sha256=""
            )
            self.assertEqual(invalid_req_empty_bundle["failure_code"], "invalid_request")
            self.assertEqual(invalid_req_empty_bundle["failed_runs"], [])

            genuine_failed = await evaluate(
                ONE_CASE, candidate, OkRollout(), ThrowingJudge(), runs_per_case=2
            )
            self.assertEqual(genuine_failed["failure_code"], "evaluation_failed")
            self.assertEqual(len(genuine_failed["failed_runs"]), 2)

            non_retiring = [
                ("invalid_request from concurrency=0", invalid_req_concurrency),
                ("invalid_request from empty bundle_sha256", invalid_req_empty_bundle),
                ("invalid_request with forged failed_runs", {**genuine_failed, "failure_code": "invalid_request"}),
                (
                    "benchmark_invalid with empty failed_runs",
                    {**genuine_failed, "failure_code": "benchmark_invalid", "failed_runs": []},
                ),
                ("benchmark_invalid with forged failed_runs", {**genuine_failed, "failure_code": "benchmark_invalid"}),
                (
                    "version_changed with empty failed_runs",
                    {**genuine_failed, "failure_code": "version_changed", "failed_runs": []},
                ),
                ("version_changed with forged failed_runs", {**genuine_failed, "failure_code": "version_changed"}),
                ("evaluation_failed with failed_runs cleared to []", {**genuine_failed, "failed_runs": []}),
                (
                    "evaluation_failed with failed_runs item failure_code=invalid_request",
                    {
                        **genuine_failed,
                        "failed_runs": [
                            {
                                "case_id": "CASE-1",
                                "run_index": 0,
                                "failure_code": "invalid_request",
                                "reason": "bad concurrency",
                            }
                        ],
                    },
                ),
                (
                    "evaluation_failed with mixed evaluation_failed and version_changed items",
                    {
                        **genuine_failed,
                        "failed_runs": [
                            {
                                "case_id": "CASE-1",
                                "run_index": 0,
                                "failure_code": "evaluation_failed",
                                "reason": "boom",
                            },
                            {
                                "case_id": "CASE-1",
                                "run_index": 1,
                                "failure_code": "version_changed",
                                "reason": "stale",
                            },
                        ],
                    },
                ),
                (
                    "evaluation_failed with failed_runs item failure_code=benchmark_invalid",
                    {
                        **genuine_failed,
                        "failed_runs": [
                            {
                                "case_id": "CASE-1",
                                "run_index": 0,
                                "failure_code": "benchmark_invalid",
                                "reason": "bad bench",
                            }
                        ],
                    },
                ),
                ("evaluation_failed with empty bundle_sha256", {**genuine_failed, "bundle_sha256": ""}),
            ]
            return non_retiring, genuine_failed

        v1_non_retiring, v1_genuine = await make_variants(v1)
        v2_non_retiring, v2_genuine = await make_variants(v2)

        for state_name, snapshot, expected_current in (
            ("promoted v2", promoted_snapshot, 2),
            ("pending v2", pending_snapshot, 1),
        ):
            for side, variants in (("baseline", v1_non_retiring), ("challenger", v2_non_retiring)):
                for label, invalid_record in variants:
                    with self.subTest(state=state_name, side=side, label=label):
                        check_tree = CandidateTree.from_json(deepcopy(snapshot))
                        res = await update(
                            check_tree,
                            ONE_CASE,
                            invalid_record if side == "baseline" else baseline,
                            invalid_record if side == "challenger" else challenger,
                            RUNTIME,
                        )
                        self.assertEqual(
                            res,
                            {"approved": False, "proof": None, "regressions": [], "reasons": ["incomplete_matrix"]},
                        )
                        self.assertEqual(check_tree.current()["version"], expected_current)
                        self.assertEqual(check_tree.get(2)["status"], "committed")
                        self.assertIsNone(check_tree.get(2)["reject_reason"])
                        self.assertEqual(check_tree.to_json(), snapshot)

            # Positive control: genuine evaluation_failed with intact failed_runs still retires v2.
            for side, failed_base, failed_chal in (
                ("baseline", v1_genuine, challenger),
                ("challenger", baseline, v2_genuine),
            ):
                with self.subTest(state=state_name, control_side=side):
                    control_tree = CandidateTree.from_json(deepcopy(snapshot))
                    res = await update(control_tree, ONE_CASE, failed_base, failed_chal, RUNTIME)
                    self.assertFalse(res["approved"])
                    self.assertEqual(res["reasons"], ["incomplete_matrix"])
                    self.assertEqual(control_tree.get(2)["status"], "rejected")
                    self.assertEqual(control_tree.get(2)["reject_reason"], "incomplete_matrix")
                    self.assertEqual(control_tree.current()["version"], 1)

    async def test_duplicate_case_ids_and_empty_runtime_leave_tree_intact(self):
        tree = CandidateTree({"AGENTS.md": "a"})
        baseline = await evaluate(ONE_CASE, tree.get(1), OkRollout(), FixedJudge(50), runs_per_case=2)
        v2 = tree.commit(1, {"AGENTS.md": "b"})
        challenger = await evaluate(ONE_CASE, v2, OkRollout(), FixedJudge(90), runs_per_case=2)
        before = tree.to_json()

        dup_bench = {
            "id": "bench-one",
            "status": "published",
            "cases": [{"id": "CASE-1", "prompt": "a"}, {"id": "CASE-1", "prompt": "b"}],
        }
        res = await update(tree, dup_bench, baseline, challenger, RUNTIME)
        self.assertEqual(res["reasons"], ["benchmark_mismatch"])
        self.assertEqual(tree.to_json(), before)

        for bad_rt in ({"provider": "", "model_id": "m"}, {"provider": "p", "model_id": ""}):
            rt_res = await update(tree, ONE_CASE, baseline, challenger, bad_rt)
            self.assertEqual(rt_res["reasons"], ["invalid_request"])
            self.assertEqual(tree.to_json(), before)

    async def test_permuted_baseline_per_case_preserves_benchmark_regression_order(self):
        tree = CandidateTree({"AGENTS.md": "base"})
        baseline = await evaluate(TWO_CASE, tree.get(1), OkRollout(), FixedJudge(80), runs_per_case=2)
        v2 = tree.commit(1, {"AGENTS.md": "worse"})
        challenger = await evaluate(TWO_CASE, v2, OkRollout(), FixedJudge(40), runs_per_case=2)
        permuted = {**baseline, "per_case": list(reversed(baseline["per_case"]))}
        override = {
            "approved_by": "reviewer",
            "approved_at": "2026-12-26T00:00:00Z",
            "reason": "waived",
            "acknowledged_regressions": ["CASE-A", "CASE-B"],
        }
        tree_a = CandidateTree.from_json(tree.to_json())
        tree_b = CandidateTree.from_json(tree.to_json())
        res_normal = await update(tree_a, TWO_CASE, baseline, challenger, RUNTIME, override=override)
        res_perm = await update(tree_b, TWO_CASE, permuted, challenger, RUNTIME, override=override)
        self.assertEqual([r["case_id"] for r in res_normal["regressions"]], ["CASE-A", "CASE-B"])
        self.assertEqual([r["case_id"] for r in res_perm["regressions"]], ["CASE-A", "CASE-B"])
        self.assertEqual(res_perm["proof"]["proof_sha256"], res_normal["proof"]["proof_sha256"])


class TestOptionValidationAndAtomicity(unittest.IsolatedAsyncioTestCase):
    async def test_run_pool_rng_and_sample_reject_invalid_options(self):
        async def one():
            return 1

        for bad in (None, 0, -1, 1.5, float("nan"), float("inf"), True, "2"):
            with self.assertRaises(ValueError):
                await run_pool([one], concurrency=bad)

        for bad in (None, True, False, float("nan"), float("inf"), float("-inf"), "7"):
            with self.assertRaises(ValueError):
                mulberry32(bad)

        rng = mulberry32(7)
        for bad in (None, 0, -2, 1.5, float("nan"), True):
            with self.assertRaises(ValueError):
                rand_int(rng, bad)

        tree = CandidateTree({"AGENTS.md": "root"})
        bank = ExperienceBank()
        calls = 0

        class Mut:
            async def propose(self, inp):
                nonlocal calls
                calls += 1
                return {"AGENTS.md": "next"}

        for kwargs in (
            {"count": None},
            {"count": 0},
            {"count": -1},
            {"count": 1.5},
            {"count": float("nan")},
            {"count": True},
            {"concurrency": None},
            {"concurrency": 0},
            {"concurrency": float("nan")},
            {"round": None},
            {"round": -1},
            {"round": 1.5},
            {"seed": None},
            {"seed": float("nan")},
            {"parent_version": True},
            {"parent_version": 0},
            {"parent_version": 1.5},
        ):
            params = {"seed": 1, "round": 1, **kwargs}
            with self.assertRaises(ValueError):
                await sample(tree, Mut(), bank, **params)
        self.assertEqual(calls, 0)

        # Partial invalid proposal must not commit earlier proposals.
        prop_count = 0

        class BadSecondMut:
            async def propose(self, inp):
                nonlocal prop_count
                prop_count += 1
                return {"AGENTS.md": "ok"} if prop_count == 1 else None

        before = tree.to_json()
        with self.assertRaises(TypeError):
            await sample(tree, BadSecondMut(), bank, seed=1, round=1, count=2)
        self.assertEqual(tree.to_json(), before)

    async def test_evaluate_rejects_bad_concurrency_bundle_and_benchmark(self):
        tree = CandidateTree({"AGENTS.md": "root"})
        rollout = OkRollout()
        for kwargs in (
            {"concurrency": None},
            {"concurrency": 0},
            {"concurrency": float("nan")},
            {"concurrency": 1.5},
            {"concurrency": True},
            {"bundle_sha256": None},
            {"bundle_sha256": ""},
        ):
            rec = await evaluate(ONE_CASE, tree.get(1), rollout, FixedJudge(50), **kwargs)
            self.assertEqual(rec["failure_code"], "invalid_request")

        invalid_benchmarks = [
            ("empty benchmark id", {"id": "", "status": "published", "cases": [{"id": "C1", "prompt": "hi"}]}),
            ("list benchmark id", {"id": [], "status": "published", "cases": [{"id": "C1", "prompt": "hi"}]}),
            ("dict benchmark id", {"id": {}, "status": "published", "cases": [{"id": "C1", "prompt": "hi"}]}),
            ("None benchmark", None),
            ("list benchmark", []),
            ("None cases", {"id": "b", "status": "published", "cases": None}),
            ("list case id", {"id": "b", "status": "published", "cases": [{"id": [], "prompt": "hi"}]}),
            ("dict case id", {"id": "b", "status": "published", "cases": [{"id": {}, "prompt": "hi"}]}),
            ("numeric case id", {"id": "b", "status": "published", "cases": [{"id": 123, "prompt": "hi"}]}),
            ("bool case id", {"id": "b", "status": "published", "cases": [{"id": True, "prompt": "hi"}]}),
            ("None case id", {"id": "b", "status": "published", "cases": [{"id": None, "prompt": "hi"}]}),
            ("empty case id", {"id": "b", "status": "published", "cases": [{"id": "", "prompt": "hi"}]}),
            ("missing case id", {"id": "b", "status": "published", "cases": [{"prompt": "hi"}]}),
            (
                "mixed valid and list case id",
                {"id": "b", "status": "published", "cases": [{"id": "C1", "prompt": "a"}, {"id": [], "prompt": "b"}]},
            ),
            (
                "duplicate case ids",
                {"id": "b", "status": "published", "cases": [{"id": "C1", "prompt": "a"}, {"id": "C1", "prompt": "b"}]},
            ),
            ("None case entry", {"id": "b", "status": "published", "cases": [None]}),
            ("list case entry", {"id": "b", "status": "published", "cases": [[]]}),
            ("str case entry", {"id": "b", "status": "published", "cases": ["C1"]}),
            ("list prompt", {"id": "b", "status": "published", "cases": [{"id": "C1", "prompt": []}]}),
        ]
        for label, bad_bench in invalid_benchmarks:
            with self.subTest(label=label):
                rec = await evaluate(bad_bench, tree.get(1), rollout, FixedJudge(50))
                self.assertEqual(rec["failure_code"], "benchmark_invalid")
                self.assertIsNone(rec["metrics"])
                self.assertIsNone(rec["evaluation_id"])
                self.assertEqual(rec["per_case"], [])
                self.assertEqual(rec["failed_runs"], [])
        self.assertEqual(rollout.calls, 0)

        baseline = await evaluate(ONE_CASE, tree.get(1), OkRollout(), FixedJudge(50), runs_per_case=2)
        v2 = tree.commit(1, {"AGENTS.md": "better"})
        challenger = await evaluate(ONE_CASE, v2, OkRollout(), FixedJudge(90), runs_per_case=2)
        before = tree.to_json()
        for label, bad_bench in invalid_benchmarks:
            with self.subTest(update_label=label):
                res = await update(tree, bad_bench, baseline, challenger, RUNTIME)
                self.assertFalse(res["approved"])
                self.assertEqual(res["reasons"], ["benchmark_mismatch"])
                self.assertEqual(tree.to_json(), before)

        # Non-empty whitespace-only case ID is accepted as a non-empty string consistently across SDKs.
        ws_rec = await evaluate(
            {"id": "b", "status": "published", "cases": [{"id": "   ", "prompt": "hi"}]},
            tree.get(1),
            OkRollout(),
            FixedJudge(50),
            runs_per_case=2,
        )
        self.assertIsNone(ws_rec["failure_code"])
        self.assertEqual([c["case_id"] for c in ws_rec["per_case"]], ["   "])

    async def test_algorithms_reject_invalid_options_before_calling_any_port(self):
        class CountingMut:
            def __init__(self):
                self.calls = 0

            async def propose(self, inp):
                self.calls += 1
                return {"AGENTS.md": "next"}

        class CountingReflect:
            def __init__(self):
                self.calls = 0

            async def reflect(self, inp):
                self.calls += 1
                return "lesson"

        for kwargs in (
            {"rounds": None},
            {"rounds": -1},
            {"rounds": 1.5},
            {"rounds": float("nan")},
            {"rounds": True},
            {"concurrency": None},
            {"concurrency": 0},
            {"concurrency": float("nan")},
            {"seed": None},
            {"seed": float("nan")},
            {"seed": True},
            {"gate_policy": None},
            {"gate_policy": "bogus"},
            {"runs_per_case": None},
            {"runs_per_case": 1.5},
            {"runs_per_case": True},
            {"runs_per_case": float("nan")},
        ):
            tree = CandidateTree({"AGENTS.md": "root"})
            bank = ExperienceBank()
            before = tree.to_json()
            rollout = OkRollout()
            judge = FixedJudge(50)
            mut = CountingMut()
            ref = CountingReflect()
            with self.assertRaises(ValueError):
                await opro_search(tree, bank, ONE_CASE, mut, rollout, judge, RUNTIME, **kwargs)
            with self.assertRaises(ValueError):
                await reflexion_loop(tree, bank, ONE_CASE, mut, ref, rollout, judge, RUNTIME, **kwargs)
            self.assertEqual(rollout.calls, 0)
            self.assertEqual(judge.calls, 0)
            self.assertEqual(mut.calls, 0)
            self.assertEqual(ref.calls, 0)
            self.assertEqual(tree.to_json(), before)
            self.assertEqual(bank.list(), [])

        for bad in (None, 0, -1, 1.5, float("nan"), True):
            tree = CandidateTree({"AGENTS.md": "root"})
            rollout = OkRollout()
            with self.assertRaises(ValueError):
                await opro_search(
                    tree, ExperienceBank(), ONE_CASE, CountingMut(), rollout, FixedJudge(50), RUNTIME,
                    candidates_per_round=bad,
                )
            self.assertEqual(rollout.calls, 0)

    async def test_algorithm_snapshots_benchmark_runtime_and_detaches_best_metrics(self):
        bench = deepcopy(ONE_CASE)
        rt = dict(RUNTIME)
        tree = CandidateTree({"AGENTS.md": "0"})

        class MutatingMut:
            async def propose(self, inp):
                bench["id"] = "mutated"
                rt["model_id"] = "mutated"
                return {"AGENTS.md": "100"}

        class FileRollout:
            async def run(self, inp):
                return {"output": inp["files"]["AGENTS.md"], "cost_usd": 0.01, "duration_ms": 1, "tokens": {"input": 1, "output": 1}}

        class ScoreJudge:
            async def judge(self, inp):
                return {"score": int(inp["output"])}

        report = await opro_search(
            tree, ExperienceBank(), bench, MutatingMut(), FileRollout(), ScoreJudge(), rt,
            rounds=1, candidates_per_round=1, seed=1,
        )
        self.assertEqual(report["best_version"], 2)
        self.assertTrue(report["rounds"][0]["candidates"][0]["approved"])
        report["best_metrics"]["score"] = 0
        self.assertEqual(report["rounds"][0]["candidates"][0]["evaluation"]["metrics"]["score"], 100)


class TestTreeBankAndCanonicalHardening(unittest.IsolatedAsyncioTestCase):
    async def test_python_bool_versions_rejected_everywhere(self):
        tree = CandidateTree({"AGENTS.md": "root"})
        self.assertFalse(tree.has(True))
        self.assertFalse(tree.has(False))
        self.assertIsNone(tree.evaluation_of(True))
        with self.assertRaises(ValueError):
            tree.get(True)
        with self.assertRaises(ValueError):
            tree.commit(True, {"AGENTS.md": "child"})
        with self.assertRaises(ValueError):
            tree.reject(True, "no")
        with self.assertRaises(ValueError):
            tree.rollback_to(True)
        with self.assertRaises(ValueError):
            tree.lineage(True)

    async def test_tampered_tree_json_and_commit_atomicity(self):
        tree = CandidateTree({"AGENTS.md": "root"})
        v2 = tree.commit(1, {"AGENTS.md": "two"})
        v3 = tree.commit(2, {"AGENTS.md": "three"})
        ev1 = await evaluate(ONE_CASE, tree.get(1), OkRollout(), FixedJudge(50))
        tree.attach_evaluation(ev1)
        base = tree.to_json()

        # Self-loop
        self_loop = deepcopy(base)
        for c in self_loop["candidates"]:
            if c["version"] == v2["version"]:
                c["parent_version"] = v2["version"]
        with self.assertRaisesRegex(ValueError, "cycle"):
            CandidateTree.from_json(self_loop)

        # 2-node cycle
        cycle = deepcopy(base)
        for c in cycle["candidates"]:
            if c["version"] == v2["version"]:
                c["parent_version"] = v3["version"]
            elif c["version"] == v3["version"]:
                c["parent_version"] = v2["version"]
        with self.assertRaisesRegex(ValueError, "cycle"):
            CandidateTree.from_json(cycle)

        # Duplicate version
        dup = deepcopy(base)
        dup["candidates"].append(deepcopy(dup["candidates"][0]))
        with self.assertRaisesRegex(ValueError, "duplicate"):
            CandidateTree.from_json(dup)

        # Rejected root
        rej_root = deepcopy(base)
        rej_root["candidates"][0]["status"] = "rejected"
        with self.assertRaisesRegex(ValueError, "root"):
            CandidateTree.from_json(rej_root)

        # Bad next_version
        for bad_next in (2.5, float("nan"), float("inf"), None, True):
            bad = deepcopy(base)
            bad["next_version"] = bad_next
            with self.assertRaisesRegex(ValueError, "next_version"):
                CandidateTree.from_json(bad)

        # Bool in effective_versions / current_version
        bad_eff = deepcopy(base)
        bad_eff["effective_versions"] = [True]
        with self.assertRaises(ValueError):
            CandidateTree.from_json(bad_eff)

        bad_cur = deepcopy(base)
        bad_cur["current_version"] = True
        with self.assertRaises(ValueError):
            CandidateTree.from_json(bad_cur)

        # Mismatched evaluation key
        bad_eval = deepcopy(base)
        bad_eval["evaluations"]["v2"] = deepcopy(ev1)
        with self.assertRaisesRegex(ValueError, "does not match"):
            CandidateTree.from_json(bad_eval)

        # Leading zero version
        with self.assertRaisesRegex(ValueError, "not an agent_state_version"):
            tree.attach_evaluation({**ev1, "agent_state_version": "v01"})

        # Commit atomicity
        next_before = tree.to_json()["next_version"]
        with self.assertRaises(TypeError):
            tree.commit(1, {"AGENTS.md": 123})
        with self.assertRaises(ValueError):
            tree.commit(999, {"AGENTS.md": "ok"})
        self.assertEqual(tree.to_json()["next_version"], next_before)

    async def test_bank_canonicalize_and_verify_proof_hardening(self):
        bank = ExperienceBank()
        with self.assertRaises(TypeError):
            await bank.append({"text": 123, "agent_state_version": "v1", "benchmark_id": "b"})
        with self.assertRaises(TypeError):
            await bank.append({"text": "ok", "agent_state_version": "v1"})

        entry = await bank.append({"text": "ok", "agent_state_version": "v1", "benchmark_id": "b"})
        restored = ExperienceBank.from_json({"entries": [{**entry, "extra": "leak"}]})
        self.assertEqual(restored.list(), [entry])
        self.assertNotIn("extra", restored.list()[0])
        with self.assertRaises(TypeError):
            ExperienceBank.from_json({"entries": [{"id": "", "text": "x", "agent_state_version": None, "benchmark_id": None}]})

        with self.assertRaises(ValueError):
            canonicalize({1: "a"})
        with self.assertRaises(ValueError):
            canonicalize(10**400)
        self.assertFalse(verify_proof_integrity(None))
        self.assertFalse(verify_proof_integrity({"proof_sha256": 123}))
        self.assertFalse(verify_proof_integrity({"proof_sha256": "abc", "bad": float("nan")}))

    async def test_safe_integer_tokens_int_sums_and_no_overflow_errors(self):
        max_safe = (1 << 53) - 1
        tree = CandidateTree({"AGENTS.md": "same"})

        # Normal evaluation must return exact int token counts, not floats.
        normal = await evaluate(ONE_CASE, tree.get(1), OkRollout(), FixedJudge(80), runs_per_case=2)
        self.assertIsNone(normal["failure_code"])
        self.assertIs(type(normal["metrics"]["tokens"]["input"]), int)
        self.assertIs(type(normal["metrics"]["tokens"]["output"]), int)
        self.assertEqual(normal["metrics"]["tokens"], {"input": 2, "output": 2})

        # Per-rollout huge int (10**309) and 2**53 must void cleanly without OverflowError or grading.
        for huge in (max_safe + 1, 10**309):
            judge = FixedJudge(80)
            rec = await evaluate(
                ONE_CASE,
                tree.get(1),
                OkRollout(lambda _i, h=huge: {"output": "ok", "cost_usd": 0.01, "duration_ms": 10, "tokens": {"input": h, "output": 1}}),
                judge,
                runs_per_case=2,
            )
            self.assertEqual(rec["failure_code"], "evaluation_failed")
            self.assertIsNone(rec["metrics"])
            self.assertEqual(judge.calls, 0)

        # Two safe-integer rollouts whose sum exceeds MAX_SAFE_INTEGER must void cleanly.
        sum_overflow = await evaluate(
            ONE_CASE,
            tree.get(1),
            OkRollout(lambda i: {"output": "ok", "cost_usd": 0.01, "duration_ms": 10, "tokens": {"input": max_safe if i == 0 else 1, "output": 1}}),
            FixedJudge(80),
            runs_per_case=2,
        )
        self.assertEqual(sum_overflow["failure_code"], "evaluation_failed")
        self.assertIsNone(sum_overflow["metrics"])
        self.assertIsNone(sum_overflow["evaluation_id"])

        # Huge int 10**309 in update(), CandidateTree.best(), and rand_int() must not raise OverflowError.
        v2 = tree.commit(1, {"AGENTS.md": "same"})
        chal = await evaluate(ONE_CASE, v2, OkRollout(), FixedJudge(90), runs_per_case=2)
        before = tree.to_json()
        for tampered, expected_reason in (
            ({**chal, "metrics": {**chal["metrics"], "cost_usd": 10**309}}, "incomplete_matrix"),
            ({**chal, "metrics": {**chal["metrics"], "tokens": {"input": 10**309, "output": 1}}}, "incomplete_matrix"),
            ({**chal, "runs_per_case": 10**309}, "runs_asymmetry"),
            ({**chal, "per_case": [{**chal["per_case"][0], "min": 10**309}]}, "incomplete_evidence"),
        ):
            res = await update(tree, ONE_CASE, normal, tampered, RUNTIME)
            self.assertFalse(res["approved"])
            self.assertEqual(res["reasons"], [expected_reason])
            self.assertEqual(tree.to_json(), before)

        tree.attach_evaluation({**chal, "metrics": {**chal["metrics"], "score": 10**309}})
        self.assertIsNone(tree.best())

        with self.assertRaises(ValueError):
            rand_int(mulberry32(1), 10**309)

    async def test_tree_safe_version_limit_and_update_non_jcs_benchmark(self):
        max_safe = (1 << 53) - 1
        base = CandidateTree({"AGENTS.md": "root"}).to_json()

        unsafe_next = deepcopy(base)
        unsafe_next["next_version"] = max_safe + 1
        with self.assertRaisesRegex(ValueError, "next_version"):
            CandidateTree.from_json(unsafe_next)

        at_limit = deepcopy(base)
        at_limit["next_version"] = max_safe
        restored = CandidateTree.from_json(at_limit)
        last = restored.commit(1, {"AGENTS.md": "last"})
        self.assertEqual(last["version"], max_safe)
        with self.assertRaisesRegex(ValueError, "limit"):
            restored.commit(1, {"AGENTS.md": "overflow"})
        self.assertEqual(restored.get(max_safe)["files"]["AGENTS.md"], "last")

        # Non-JCS benchmark extra field in update() must return benchmark_mismatch, not crash.
        tree = CandidateTree({"AGENTS.md": "base"})
        baseline = await evaluate(ONE_CASE, tree.get(1), OkRollout(), FixedJudge(50), runs_per_case=2)
        v2 = tree.commit(1, {"AGENTS.md": "better"})
        challenger = await evaluate(ONE_CASE, v2, OkRollout(), FixedJudge(90), runs_per_case=2)
        before = tree.to_json()
        non_jcs_bench = {
            "id": "bench-one",
            "status": "published",
            "cases": [{"id": "CASE-1", "prompt": "Answer the prompt.", "extra": float("nan")}],
        }
        res = await update(tree, non_jcs_bench, baseline, challenger, RUNTIME)
        self.assertFalse(res["approved"])
        self.assertEqual(res["reasons"], ["benchmark_mismatch"])
        self.assertEqual(tree.to_json(), before)


if __name__ == "__main__":
    unittest.main()
