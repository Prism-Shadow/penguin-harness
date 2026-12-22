"""Primitive behavior of the Python SDK, mirroring the TypeScript suite's scenarios.

- Given children committed and rejected, Then versions are never reused.
- Given a candidate the gate never approved, When rollback is asked, Then it is refused
  even with a complete evaluation attached; only the root and approved versions roll back,
  and no public method promotes a version to current.
- Given a complete matrix, Then metrics aggregate and an evaluation id is sealed; Given a
  missing cell, Then metrics and id are null with a failure code.
- Given two records, Then the gate approves a real improvement with a verifiable proof,
  refuses regressions, asymmetric runs, foreign candidate snapshots and evidence that
  contradicts its individual runs, and honors a complete override.
- Given a parent's files, When the mutation edits them in place, Then the tree is untouched.
- Given the root as a challenger, When the gate refuses, Then the root is never rejected.
- Given identical lesson content, Then the bank stores it once.
"""

import json
import unittest

from rsi_simple import (
    CandidateTree,
    ExperienceBank,
    evaluate,
    evaluation_id,
    sample,
    update,
    verify_proof_integrity,
)

BENCHMARK = {
    "id": "synthetic-report",
    "status": "published",
    "cases": [
        {"id": "CASE-001", "prompt": "Write the alpha report."},
        {"id": "CASE-002", "prompt": "Write the beta report."},
    ],
}
RUNTIME = {"provider": "custom", "model_id": "claude-4-8"}


class Rollout:
    def __init__(self):
        self.inputs = []

    async def run(self, input):
        self.inputs.append(input)
        output = input["files"].get("AGENTS.md", "")
        return {
            "output": output,
            "cost_usd": 0.001 * len(output),
            "duration_ms": 10,
            "tokens": {"input": 100, "output": 20},
        }


class Evaluator:
    def __init__(self):
        self.inputs = []

    async def judge(self, input):
        self.inputs.append(input)
        good = "RSI-GOOD-A" if input["case_id"] == "CASE-001" else "RSI-GOOD-B"
        score = 100 if good in input["output"] else 50 if "RSI-OK" in input["output"] else 0
        return {"score": score}


async def evaluated(tree, content):
    candidate = tree.commit(tree.current()["version"], {"AGENTS.md": content})
    record = await evaluate(BENCHMARK, candidate, Rollout(), Evaluator(), runs_per_case=2)
    tree.attach_evaluation(record)
    return candidate["version"], record


async def evaluate_current(tree):
    record = await evaluate(BENCHMARK, tree.current(), Rollout(), Evaluator(), runs_per_case=2)
    tree.attach_evaluation(record)
    return record


class TestTree(unittest.IsolatedAsyncioTestCase):
    async def test_versions_never_reused(self):
        tree = CandidateTree({"AGENTS.md": "root"})
        v2 = tree.commit(1, {"AGENTS.md": "two"})
        tree.reject(v2["version"], "gate failed")
        tree.rollback_to(1)
        self.assertEqual(tree.commit(1, {})["version"], 3)
        self.assertEqual(tree.get(2)["status"], "rejected")
        with self.assertRaises(ValueError):
            tree.rollback_to(2)

    async def test_json_round_trip_raises_stale_next_version(self):
        tree = CandidateTree({})
        tree.commit(1, {})
        json = tree.to_json()
        json["next_version"] = 1
        restored = CandidateTree.from_json(json)
        self.assertEqual(restored.commit(1, {})["version"], 3)

    async def test_refuses_rollback_to_a_candidate_the_gate_never_approved(self):
        tree = CandidateTree({"AGENTS.md": "root"})
        tree.commit(1, {"AGENTS.md": "two"})
        self.assertFalse(hasattr(tree, "promote"))
        with self.assertRaises(ValueError):
            tree.rollback_to(2)
        self.assertEqual(tree.current()["version"], 1)
        record = {
            "evaluation_id": "e" * 64,
            "benchmark_id": "b",
            "benchmark_content_sha256": "b" * 64,
            "agent_state_version": "v2",
            "bundle_sha256": "absent",
            "runs_per_case": 2,
            "metrics": {
                "score": 60,
                "cost_usd": 0,
                "duration_ms": 0,
                "tokens": {"input": 0, "output": 0},
            },
            "per_case": [],
            "failure_code": None,
            "failed_runs": [],
        }
        tree.attach_evaluation(record)
        with self.assertRaises(ValueError):
            tree.rollback_to(2)
        self.assertEqual(tree.current()["version"], 1)

    async def test_rolls_back_to_the_root_and_gate_approved_versions_only(self):
        tree = CandidateTree({"AGENTS.md": "RSI-OK"})
        base = await evaluate(BENCHMARK, tree.current(), Rollout(), Evaluator(), runs_per_case=2)
        challenger_candidate = tree.commit(1, {"AGENTS.md": "RSI-GOOD-A RSI-GOOD-B"})
        challenger = await evaluate(
            BENCHMARK, challenger_candidate, Rollout(), Evaluator(), runs_per_case=2
        )
        tree.attach_evaluation(challenger)
        result = await update(tree, BENCHMARK, base, challenger, RUNTIME)
        self.assertTrue(result["approved"])
        tree.rollback_to(1)
        self.assertEqual(tree.current()["version"], 1)
        tree.rollback_to(2)
        self.assertEqual(tree.current()["version"], 2)
        v3 = tree.commit(2, {"AGENTS.md": "RSI-OK"})
        record = await evaluate(BENCHMARK, v3, Rollout(), Evaluator(), runs_per_case=2)
        tree.attach_evaluation(record)
        with self.assertRaises(ValueError):
            tree.rollback_to(3)
        self.assertEqual(tree.current()["version"], 2)

    async def test_reject_falls_back_past_never_approved_ancestors(self):
        tree = CandidateTree({"AGENTS.md": "RSI-OK"})
        v2 = tree.commit(1, {"AGENTS.md": "RSI-OK"})
        base = await evaluate(BENCHMARK, v2, Rollout(), Evaluator(), runs_per_case=2)
        challenger_candidate = tree.commit(2, {"AGENTS.md": "RSI-GOOD-A RSI-GOOD-B"})
        challenger = await evaluate(
            BENCHMARK, challenger_candidate, Rollout(), Evaluator(), runs_per_case=2
        )
        tree.attach_evaluation(challenger)
        result = await update(tree, BENCHMARK, base, challenger, RUNTIME)
        self.assertTrue(result["approved"])
        self.assertEqual(tree.current()["version"], 3)
        tree.reject(3, "no")
        self.assertEqual(tree.current()["version"], 1)

    async def test_reject_falls_back_past_rejected_ancestors(self):
        tree = CandidateTree({"AGENTS.md": "RSI-OK"})
        base = await evaluate(BENCHMARK, tree.current(), Rollout(), Evaluator(), runs_per_case=2)
        v2 = tree.commit(1, {"AGENTS.md": "RSI-GOOD-A RSI-OK"})
        challenger = await evaluate(BENCHMARK, v2, Rollout(), Evaluator(), runs_per_case=2)
        tree.attach_evaluation(challenger)
        result = await update(tree, BENCHMARK, base, challenger, RUNTIME)
        self.assertTrue(result["approved"])
        base = await evaluate(BENCHMARK, tree.get(2), Rollout(), Evaluator(), runs_per_case=2)
        v3 = tree.commit(2, {"AGENTS.md": "RSI-GOOD-A RSI-GOOD-B"})
        challenger = await evaluate(BENCHMARK, v3, Rollout(), Evaluator(), runs_per_case=2)
        tree.attach_evaluation(challenger)
        result = await update(tree, BENCHMARK, base, challenger, RUNTIME)
        self.assertTrue(result["approved"])
        self.assertEqual(tree.current()["version"], 3)
        tree.reject(2, "superseded")
        tree.reject(3, "no")
        self.assertEqual(tree.current()["version"], 1)

    async def test_reject_refuses_the_root_even_when_it_is_not_current(self):
        tree = CandidateTree({"AGENTS.md": "RSI-OK"})
        base = await evaluate(BENCHMARK, tree.current(), Rollout(), Evaluator(), runs_per_case=2)
        v2 = tree.commit(1, {"AGENTS.md": "RSI-GOOD-A RSI-GOOD-B"})
        challenger = await evaluate(BENCHMARK, v2, Rollout(), Evaluator(), runs_per_case=2)
        tree.attach_evaluation(challenger)
        result = await update(tree, BENCHMARK, base, challenger, RUNTIME)
        self.assertTrue(result["approved"])
        self.assertEqual(tree.current()["version"], 2)
        with self.assertRaises(ValueError) as caught:
            tree.reject(1, "retire")
        self.assertEqual(str(caught.exception), "cannot reject the root")
        self.assertEqual(tree.get(1)["status"], "committed")
        self.assertIsNone(tree.get(1)["reject_reason"])
        self.assertEqual(tree.current()["version"], 2)
        tree.reject(2, "withdraw")
        self.assertEqual(tree.current()["version"], 1)
        self.assertEqual(tree.get(2)["status"], "rejected")

    async def test_reject_validates_the_retreat_before_mutating(self):
        tree = CandidateTree({"AGENTS.md": "RSI-OK"})
        with self.assertRaises(ValueError):
            tree.reject(1, "no")
        self.assertEqual(tree.get(1)["status"], "committed")
        self.assertIsNone(tree.get(1)["reject_reason"])
        self.assertEqual(tree.current()["version"], 1)

    async def test_json_round_trip_preserves_approvals(self):
        tree = CandidateTree({"AGENTS.md": "RSI-OK"})
        base = await evaluate(BENCHMARK, tree.current(), Rollout(), Evaluator(), runs_per_case=2)
        challenger_candidate = tree.commit(1, {"AGENTS.md": "RSI-GOOD-A RSI-GOOD-B"})
        challenger = await evaluate(
            BENCHMARK, challenger_candidate, Rollout(), Evaluator(), runs_per_case=2
        )
        tree.attach_evaluation(challenger)
        result = await update(tree, BENCHMARK, base, challenger, RUNTIME)
        self.assertTrue(result["approved"])
        restored = CandidateTree.from_json(json.loads(json.dumps(tree.to_json())))
        restored.rollback_to(1)
        restored.rollback_to(2)
        self.assertEqual(restored.current()["version"], 2)
        v3 = restored.commit(2, {})
        record = await evaluate(BENCHMARK, v3, Rollout(), Evaluator(), runs_per_case=2)
        restored.attach_evaluation(record)
        with self.assertRaises(ValueError):
            restored.rollback_to(3)
        tampered = tree.to_json()
        tampered["effective_versions"] = [1]
        with self.assertRaises(ValueError):
            CandidateTree.from_json(tampered)


class TestEvaluate(unittest.IsolatedAsyncioTestCase):
    async def test_complete_matrix_aggregates_and_isolates_the_rubric(self):
        tree = CandidateTree({"AGENTS.md": "RSI-GOOD-A RSI-OK"})
        evaluator = Evaluator()
        record = await evaluate(BENCHMARK, tree.current(), Rollout(), evaluator, runs_per_case=2)
        self.assertIsNone(record["failure_code"])
        self.assertEqual(record["metrics"]["score"], 75)
        self.assertEqual([c["mean"] for c in record["per_case"]], [100, 50])
        self.assertEqual(record["metrics"]["tokens"], {"input": 400, "output": 80})
        self.assertTrue(all("files" not in i for i in evaluator.inputs))

    async def test_missing_cell_voids_the_matrix(self):
        tree = CandidateTree({"AGENTS.md": "RSI-GOOD-A RSI-GOOD-B"})
        inner = Rollout()

        class Crashing:
            async def run(self, input):
                if input["case"]["id"] == "CASE-002" and input["run_index"] == 1:
                    raise RuntimeError("session crashed")
                return await inner.run(input)

        record = await evaluate(BENCHMARK, tree.current(), Crashing(), Evaluator(), runs_per_case=2)
        self.assertIsNone(record["metrics"])
        self.assertIsNone(record["evaluation_id"])
        self.assertEqual(record["failure_code"], "evaluation_failed")
        self.assertEqual(len(record["failed_runs"]), 1)
        self.assertEqual(record["failed_runs"][0]["reason"], "session crashed")

    async def test_failed_rollout_cannot_change_the_evaluated_snapshot(self):
        tree = CandidateTree({"AGENTS.md": "RSI-OK"})
        seen = []

        class Corrupting:
            async def run(self, input):
                seen.append(input["files"].get("AGENTS.md"))
                input["files"]["AGENTS.md"] = "corrupted"
                raise RuntimeError("session crashed")

        record = await evaluate(
            BENCHMARK,
            tree.current(),
            Corrupting(),
            Evaluator(),
            runs_per_case=2,
            concurrency=1,
        )
        self.assertEqual(record["failure_code"], "evaluation_failed")
        self.assertIsNone(record["metrics"])
        self.assertEqual(len(record["failed_runs"]), 4)
        self.assertEqual(seen, ["RSI-OK"] * 4)
        self.assertEqual(tree.current()["files"], {"AGENTS.md": "RSI-OK"})

    async def test_extra_case_fields_never_reach_the_rollout(self):
        tree = CandidateTree({"AGENTS.md": "RSI-OK"})
        benchmark = {
            **BENCHMARK,
            "cases": [{**c, "rubric": "the secret rubric"} for c in BENCHMARK["cases"]],
        }
        inner = Rollout()

        class Capturing:
            async def run(self, input):
                return await inner.run(input)

        record = await evaluate(benchmark, tree.current(), Capturing(), Evaluator(), runs_per_case=2)
        self.assertIsNone(record["failure_code"])
        self.assertEqual(len(inner.inputs), 2 * len(BENCHMARK["cases"]))
        for i in inner.inputs:
            self.assertEqual(sorted(i["case"].keys()), ["id", "prompt"])


class TestUpdate(unittest.IsolatedAsyncioTestCase):
    async def test_approves_improvement_with_verifiable_proof(self):
        tree = CandidateTree({"AGENTS.md": ""})
        _, base = await evaluated(tree, "")
        version, challenger = await evaluated(tree, "RSI-GOOD-A RSI-GOOD-B")
        result = await update(tree, BENCHMARK, base, challenger, RUNTIME)
        self.assertTrue(result["approved"])
        self.assertEqual(tree.current()["version"], version)
        self.assertEqual(result["proof"]["delta"]["score"], 100)
        self.assertTrue(verify_proof_integrity(result["proof"]))

    async def test_refuses_per_case_regression(self):
        tree = CandidateTree({"AGENTS.md": ""})
        _, base = await evaluated(tree, "RSI-GOOD-B")
        _, challenger = await evaluated(tree, "RSI-GOOD-A RSI-OK")
        result = await update(tree, BENCHMARK, base, challenger, RUNTIME)
        self.assertFalse(result["approved"])
        self.assertEqual(
            result["regressions"],
            [{"case_id": "CASE-002", "baseline_score": 100, "candidate_score": 50}],
        )
        self.assertIn("per_case_regressions", result["reasons"])

    async def test_refuses_asymmetric_runs_and_tampered_id(self):
        tree = CandidateTree({"AGENTS.md": ""})
        _, base = await evaluated(tree, "")
        _, challenger = await evaluated(tree, "RSI-GOOD-A RSI-GOOD-B")
        asymmetric = await update(
            tree, BENCHMARK, {**base, "runs_per_case": 1}, challenger, RUNTIME
        )
        self.assertIn("runs_asymmetry", asymmetric["reasons"])
        # The first refusal rejected that version for good; tampering needs a fresh challenger.
        _, challenger = await evaluated(tree, "RSI-GOOD-A RSI-GOOD-B")
        challenger["metrics"]["score"] += 1
        tampered = await update(tree, BENCHMARK, base, challenger, RUNTIME)
        self.assertIn("evaluation_id_mismatch", tampered["reasons"])

    async def test_refuses_failed_records_and_out_of_range_scores_on_either_side(self):
        benchmark = {
            "id": "single-case",
            "status": "published",
            "cases": [{"id": "CASE-001", "prompt": "Write the report."}],
        }

        class Rollout70:
            async def run(self, input):
                output = input["files"].get("AGENTS.md", "")
                return {
                    "output": output,
                    "cost_usd": 0.001 * len(output),
                    "duration_ms": 10,
                    "tokens": {"input": 100, "output": 20},
                }

        class Evaluator70:
            async def judge(self, input):
                return {"score": 70 if input["output"] == "70" else 0}

        async def fresh_single():
            tree = CandidateTree({"AGENTS.md": "0"})
            baseline = await evaluate(
                benchmark, tree.current(), Rollout70(), Evaluator70(), runs_per_case=2
            )
            tree.attach_evaluation(baseline)
            candidate = tree.commit(1, {"AGENTS.md": "70"})
            challenger = await evaluate(
                benchmark, candidate, Rollout70(), Evaluator70(), runs_per_case=2
            )
            tree.attach_evaluation(challenger)
            return tree, baseline, challenger

        tree, baseline, challenger = await fresh_single()
        approved = await update(tree, benchmark, baseline, challenger, RUNTIME)
        self.assertTrue(approved["approved"])

        def set_scores(value):
            return lambda r: {
                **r,
                "per_case": [{**e, "scores": list(value)} for e in r["per_case"]],
            }

        scenarios = [
            (
                "failure_code",
                lambda r: {**r, "failure_code": "evaluation_failed"},
                ["incomplete_matrix"],
            ),
            (
                "failed_runs",
                lambda r: {
                    **r,
                    "failed_runs": [
                        {
                            "case_id": "CASE-001",
                            "run_index": 0,
                            "failure_code": "evaluation_failed",
                            "reason": "boom",
                        }
                    ],
                },
                ["incomplete_matrix"],
            ),
            ("out_of_range", set_scores([30, 110]), ["invalid_score"]),
            ("non_finite", set_scores([float("nan"), 70]), ["invalid_score"]),
        ]
        for side in ("baseline", "challenger"):
            for name, mutate, reasons in scenarios:
                tree, baseline, challenger = await fresh_single()
                result = await update(
                    tree,
                    benchmark,
                    mutate(baseline) if side == "baseline" else baseline,
                    mutate(challenger) if side == "challenger" else challenger,
                    RUNTIME,
                )
                self.assertFalse(result["approved"], "%s: %s" % (side, name))
                self.assertEqual(result["reasons"], reasons, "%s: %s" % (side, name))

    async def test_pareto_refuses_cost_regression(self):
        tree = CandidateTree({"AGENTS.md": ""})
        _, base = await evaluated(tree, "RSI-OK")
        _, challenger = await evaluated(tree, "RSI-GOOD-A RSI-GOOD-B")
        strict = await update(tree, BENCHMARK, base, challenger, RUNTIME)
        self.assertTrue(strict["approved"])
        pareto = await update(tree, BENCHMARK, base, challenger, RUNTIME, gate_policy="pareto")
        self.assertFalse(pareto["approved"])
        self.assertIn("not_pareto_improved", pareto["reasons"])

    async def test_complete_override_approves_a_worse_candidate(self):
        tree = CandidateTree({"AGENTS.md": ""})
        _, base = await evaluated(tree, "RSI-OK")
        _, challenger = await evaluated(tree, "")
        override = {
            "approved_by": "ada",
            "approved_at": "2026-12-21T00:00:00.000Z",
            "reason": "shipping the simpler prompt",
            "acknowledged_regressions": ["CASE-001", "CASE-002"],
        }
        result = await update(tree, BENCHMARK, base, challenger, RUNTIME, override=override)
        self.assertTrue(result["approved"])
        self.assertEqual(result["proof"]["gate_decision"], "override_by_user")
        self.assertTrue(verify_proof_integrity(result["proof"]))

    async def test_refuses_missing_duplicated_or_short_per_case_evidence(self):
        mutations = [
            lambda r: {**r, "per_case": []},
            lambda r: {**r, "per_case": [r["per_case"][0], r["per_case"][0]]},
            lambda r: {**r, "per_case": [{**e, "scores": e["scores"][:1]} for e in r["per_case"]]},
        ]
        for mutate in mutations:
            tree = CandidateTree({"AGENTS.md": ""})
            _, base = await evaluated(tree, "RSI-OK")
            _, challenger = await evaluated(tree, "RSI-GOOD-A RSI-OK")
            result = await update(tree, BENCHMARK, base, mutate(challenger), RUNTIME)
            self.assertFalse(result["approved"])
            self.assertEqual(result["reasons"], ["incomplete_evidence"])
        tree = CandidateTree({"AGENTS.md": ""})
        _, base = await evaluated(tree, "RSI-OK")
        _, challenger = await evaluated(tree, "RSI-GOOD-A RSI-OK")
        result = await update(tree, BENCHMARK, {**base, "per_case": []}, challenger, RUNTIME)
        self.assertEqual(result["reasons"], ["incomplete_evidence"])
        honest_tree = CandidateTree({"AGENTS.md": ""})
        _, honest_base = await evaluated(honest_tree, "RSI-OK")
        _, honest_challenger = await evaluated(honest_tree, "RSI-GOOD-A RSI-OK")
        honest = await update(honest_tree, BENCHMARK, honest_base, honest_challenger, RUNTIME)
        self.assertTrue(honest["approved"])

    async def test_refuses_tampered_mean_or_score_with_intact_id(self):
        honest_tree = CandidateTree({"AGENTS.md": ""})
        _, honest_base = await evaluated(honest_tree, "RSI-GOOD-B")
        _, honest_challenger = await evaluated(honest_tree, "RSI-GOOD-A RSI-OK")
        honest = await update(honest_tree, BENCHMARK, honest_base, honest_challenger, RUNTIME)
        self.assertIn("per_case_regressions", honest["reasons"])

        # The mean is lifted but the individual runs still say 50.
        mean_tree = CandidateTree({"AGENTS.md": ""})
        _, mean_base = await evaluated(mean_tree, "RSI-GOOD-B")
        _, mean_challenger = await evaluated(mean_tree, "RSI-GOOD-A RSI-OK")
        lifted_mean = {
            **mean_challenger,
            "per_case": [
                {**e, "mean": 100} if e["case_id"] == "CASE-002" else e
                for e in mean_challenger["per_case"]
            ],
        }
        mean_result = await update(mean_tree, BENCHMARK, mean_base, lifted_mean, RUNTIME)
        self.assertFalse(mean_result["approved"])
        self.assertEqual(mean_result["reasons"], ["inconsistent_evidence"])
        self.assertEqual(mean_tree.current()["version"], 1)

        # The overall score is lifted and the id resealed over the tampered metrics.
        score_tree = CandidateTree({"AGENTS.md": ""})
        _, score_base = await evaluated(score_tree, "")
        _, score_challenger = await evaluated(score_tree, "RSI-GOOD-A RSI-GOOD-B")
        lifted_metrics = {**score_challenger["metrics"], "score": 105}
        resealed = {
            **score_challenger,
            "metrics": lifted_metrics,
            "evaluation_id": evaluation_id(
                score_challenger["benchmark_content_sha256"],
                score_challenger["bundle_sha256"],
                score_challenger["agent_state_version"],
                score_challenger["runs_per_case"],
                lifted_metrics,
            ),
        }
        score_result = await update(score_tree, BENCHMARK, score_base, resealed, RUNTIME)
        self.assertEqual(score_result["reasons"], ["inconsistent_evidence"])

        # The baseline's evidence is held to the same standard.
        base_tree = CandidateTree({"AGENTS.md": ""})
        _, base_evaluated = await evaluated(base_tree, "RSI-GOOD-B")
        _, base_challenger = await evaluated(base_tree, "RSI-GOOD-A RSI-GOOD-B")
        lifted_baseline = {
            **base_evaluated,
            "per_case": [
                {**e, "mean": e["mean"] + 5} if e["case_id"] == "CASE-001" else e
                for e in base_evaluated["per_case"]
            ],
        }
        base_result = await update(base_tree, BENCHMARK, lifted_baseline, base_challenger, RUNTIME)
        self.assertEqual(base_result["reasons"], ["inconsistent_evidence"])

    async def test_refuses_a_record_from_another_tree(self):
        a = CandidateTree({"AGENTS.md": "RSI-OK"})
        a_root = await evaluate_current(a)
        a.commit(1, {"AGENTS.md": "A-two"})
        b = CandidateTree({"AGENTS.md": "RSI-OK"})
        _, foreign = await evaluated(b, "RSI-GOOD-A RSI-GOOD-B")
        result = await update(a, BENCHMARK, a_root, foreign, RUNTIME)
        self.assertFalse(result["approved"])
        self.assertEqual(result["reasons"], ["candidate_mismatch"])
        # A foreign record must not burn this tree's unevaluated version.
        self.assertEqual(a.current()["version"], 1)
        self.assertEqual(a.get(2)["status"], "committed")
        self.assertIsNone(a.get(2)["reject_reason"])

        c = CandidateTree({"AGENTS.md": "RSI-GOOD-A RSI-GOOD-B"})
        foreign_baseline = await evaluate_current(c)
        own = CandidateTree({"AGENTS.md": "RSI-OK"})
        await evaluate_current(own)
        _, own_challenger = await evaluated(own, "RSI-GOOD-A RSI-GOOD-B")
        baseline_result = await update(own, BENCHMARK, foreign_baseline, own_challenger, RUNTIME)
        self.assertEqual(baseline_result["reasons"], ["candidate_mismatch"])
        self.assertEqual(own.current()["version"], 1)
        self.assertEqual(own.get(2)["status"], "committed")

    async def test_refuses_the_root_as_challenger_without_rejecting_it(self):
        tree = CandidateTree({"AGENTS.md": "RSI-OK"})
        root = await evaluate_current(tree)
        result = await update(tree, BENCHMARK, root, root, RUNTIME)
        self.assertFalse(result["approved"])
        self.assertIn("score_did_not_improve", result["reasons"])
        self.assertEqual(tree.get(1)["status"], "committed")
        self.assertIsNone(tree.get(1)["reject_reason"])
        self.assertEqual(tree.current()["version"], 1)

        tampered_tree = CandidateTree({"AGENTS.md": "RSI-OK"})
        tampered_root = await evaluate_current(tampered_tree)
        tampered = {
            **tampered_root,
            "per_case": [{**e, "mean": e["mean"] + 1} for e in tampered_root["per_case"]],
        }
        tampered_result = await update(tampered_tree, BENCHMARK, tampered_root, tampered, RUNTIME)
        self.assertEqual(tampered_result["reasons"], ["inconsistent_evidence"])
        self.assertEqual(tampered_tree.get(1)["status"], "committed")
        self.assertIsNone(tampered_tree.get(1)["reject_reason"])
        self.assertEqual(tampered_tree.current()["version"], 1)


class TestSampleAndBank(unittest.IsolatedAsyncioTestCase):
    async def test_sample_commits_in_order_and_banks_dedup(self):
        tree = CandidateTree({"AGENTS.md": "root"})
        bank = ExperienceBank()
        await bank.append({"text": "one", "agent_state_version": "v1", "benchmark_id": "b"})
        await bank.append({"text": "one", "agent_state_version": "v1", "benchmark_id": "b"})
        self.assertEqual(len(bank.list()), 1)

        class Mutation:
            async def propose(self, input):
                return {"AGENTS.md": "child-%d" % input["seed"]}

        candidates = await sample(tree, Mutation(), bank, seed=42, round=1, count=2)
        self.assertEqual([c["version"] for c in candidates], [2, 3])

    async def test_bank_entries_stay_private_on_append_list_and_export(self):
        bank = ExperienceBank()
        content = {"text": "original", "agent_state_version": "v1", "benchmark_id": "b"}
        appended = await bank.append(content)
        appended["text"] = "modified"
        bank.list()[0]["text"] = "modified"
        bank.to_json()["entries"][0]["text"] = "modified"
        expected = {"id": appended["id"], **content}
        self.assertEqual(bank.list(), [expected])
        again = await bank.append(dict(content))
        self.assertEqual(again, expected)
        self.assertEqual(bank.list(), [expected])

    async def test_parent_files_survive_an_in_place_mutation_edit(self):
        tree = CandidateTree({"AGENTS.md": "original"})

        class Corrupting:
            async def propose(self, input):
                input["parent"]["files"]["AGENTS.md"] = "corrupted"
                return {"AGENTS.md": "child"}

        candidates = await sample(tree, Corrupting(), ExperienceBank(), seed=1, round=1)
        self.assertEqual(tree.get(1)["files"], {"AGENTS.md": "original"})
        self.assertEqual(candidates[0]["files"], {"AGENTS.md": "child"})


if __name__ == "__main__":
    unittest.main()