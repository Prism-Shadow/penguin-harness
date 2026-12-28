"""Cross-SDK conformance against the frozen vectors (../test/vectors.json).

- Given the frozen vectors, When every digest is recomputed, Then each matches the
  TypeScript reference: JCS forms, SHA-256, domain hashes, the RNG stream, the evaluation
  ID and the proof hash.
- Given the frozen synthetic OPRO trajectory, When replayed, Then the report and tree equal
  the freeze exactly.
- Given the summation-parity recipe, When evaluate aggregates 10 identical runs, Then the
  full record equals the freeze (left-to-right floats, not compensated sums).
- Given the behavior recipes, When each gate/tree/seed scenario replays, Then reasons,
  failure codes, tie-breaks, rollback scope, evidence consistency, candidate identity,
  atomic rejection, the mutation copy and draws equal the freeze.
"""

import json
import unittest
from decimal import Decimal
from pathlib import Path

from rsi_simple import (
    CandidateTree,
    ExperienceBank,
    canonicalize,
    domain_hash,
    evaluate,
    evaluation_id,
    mulberry32,
    opro_search,
    proof_sha256,
    sample,
    sha256_hex,
    update,
)

VECTORS = json.loads(
    (Path(__file__).resolve().parents[2] / "test" / "vectors.json").read_text(encoding="utf-8")
)


class TestFrozenDigests(unittest.TestCase):
    def test_canonical_forms(self):
        for case in VECTORS["canonical"]:
            self.assertEqual(canonicalize(case["value"]), case["canonical"])

    def test_sha256(self):
        for case in VECTORS["sha256"]:
            self.assertEqual(sha256_hex(case["input"]), case["hex"])

    def test_domain_hashes(self):
        for case in VECTORS["domain"]:
            self.assertEqual(domain_hash(case["domain"], case["payload"]), case["hex"])

    def test_rng_stream(self):
        rng = mulberry32(VECTORS["rng"]["seed"])
        self.assertEqual([rng() for _ in VECTORS["rng"]["values"]], VECTORS["rng"]["values"])

    def test_evaluation_id(self):
        case = VECTORS["evaluation_id"]
        i = case["input"]
        self.assertEqual(
            evaluation_id(
                i["benchmark_content_sha256"],
                i["bundle_sha256"],
                i["agent_state_version"],
                i["runs_per_case"],
                i["metrics"],
            ),
            case["hex"],
        )

    def test_evaluation_id_float_runs_normalize_to_the_integer_hex(self):
        case = VECTORS["evaluation_id_runs_float"]
        i = case["input"]
        self.assertEqual(
            evaluation_id(
                i["benchmark_content_sha256"],
                i["bundle_sha256"],
                i["agent_state_version"],
                2.0,
                i["metrics"],
            ),
            case["hex"],
        )

    def test_proof_hash(self):
        self.assertEqual(proof_sha256(VECTORS["proof"]["unsigned"]), VECTORS["proof"]["hex"])


class TestFrozenOproTrajectory(unittest.IsolatedAsyncioTestCase):
    async def test_replay(self):
        t = VECTORS["opro_trajectory"]
        script = t["mutation_script"]
        call = 0

        class Mutation:
            async def propose(self, input):
                nonlocal call
                round_script = script[input["round"] - 1] if input["round"] - 1 < len(script) else []
                content = round_script[call % max(1, len(round_script))] if round_script else ""
                call += 1
                return {"AGENTS.md": content}

        class Rollout:
            async def run(self, input):
                output = input["files"].get("AGENTS.md", "")
                return {
                    "output": output,
                    "cost_usd": 0.001 * len(output),
                    "duration_ms": 10,
                    "tokens": {"input": 100, "output": 20},
                }

        class Evaluator:
            async def judge(self, input):
                good = "RSI-GOOD-A" if input["case_id"] == "CASE-001" else "RSI-GOOD-B"
                score = 100 if good in input["output"] else 50 if "RSI-OK" in input["output"] else 0
                return {"score": score}

        tree = CandidateTree(t["root_files"])
        report = await opro_search(
            tree,
            ExperienceBank(),
            VECTORS["benchmark"],
            Mutation(),
            Rollout(),
            Evaluator(),
            t["runtime"],
            **t["options"],
        )
        self.assertEqual(report, t["expected_report"])
        self.assertEqual(tree.to_json(), t["expected_tree"])


class Rollout:
    async def run(self, input):
        output = input["files"].get("AGENTS.md", "")
        return {
            "output": output,
            "cost_usd": 0.001 * len(output),
            "duration_ms": 10,
            "tokens": {"input": 100, "output": 20},
        }


class Evaluator:
    async def judge(self, input):
        good = "RSI-GOOD-A" if input["case_id"] == "CASE-001" else "RSI-GOOD-B"
        score = 100 if good in input["output"] else 50 if "RSI-OK" in input["output"] else 0
        return {"score": score}


async def eval_root(tree):
    return await evaluate(VECTORS["benchmark"], tree.get(1), Rollout(), Evaluator(), runs_per_case=2)


async def eval_content(tree, content):
    candidate = tree.commit(tree.current()["version"], {"AGENTS.md": content})
    record = await evaluate(VECTORS["benchmark"], candidate, Rollout(), Evaluator(), runs_per_case=2)
    tree.attach_evaluation(record)
    return record


class TestSummationParity(unittest.IsolatedAsyncioTestCase):
    async def test_ten_identical_runs_keep_the_uncompensated_floats(self):
        s = VECTORS["summation_parity"]

        class ConstantRollout:
            async def run(self, input):
                return {**s["rollout_result"], "tokens": dict(s["rollout_result"]["tokens"])}

        class ConstantEvaluator:
            async def judge(self, input):
                return {"score": s["judge_score"]}

        record = await evaluate(
            s["benchmark"], s["candidate"], ConstantRollout(), ConstantEvaluator(),
            runs_per_case=s["runs_per_case"],
        )
        self.assertEqual(record, s["expected_record"])


class TestFrozenBehavior(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.b = VECTORS["behavior"]
        self.runtime = VECTORS["opro_trajectory"]["runtime"]

    async def test_unknown_and_malformed_version_leave_the_tree_alone(self):
        for scenario in (self.b["unknown_version"], self.b["malformed_version"]):
            tree = CandidateTree({"AGENTS.md": ""})
            base = await eval_root(tree)
            result = await update(
                tree, VECTORS["benchmark"], base,
                {**base, "agent_state_version": scenario["challenger_agent_state_version"]},
                self.runtime,
            )
            self.assertEqual(result["reasons"], scenario["expected_reasons"])
            self.assertEqual(result["approved"], scenario["expected_approved"])
            self.assertEqual(tree.get(1)["status"], "committed")

    async def test_rejected_version_refuses_with_a_structured_reason(self):
        tree = CandidateTree({"AGENTS.md": ""})
        base = await eval_root(tree)
        challenger = await eval_content(tree, "RSI-GOOD-A RSI-GOOD-B")
        tree.reject(2, "test")
        result = await update(tree, VECTORS["benchmark"], base, challenger, self.runtime)
        self.assertEqual(result["reasons"], self.b["rejected_version"]["expected_reasons"])
        self.assertEqual(result["approved"], self.b["rejected_version"]["expected_approved"])

    async def test_override_must_acknowledge_every_regression(self):
        for scenario in (self.b["override_empty_ack"], self.b["override_partial_ack"]):
            tree = CandidateTree({"AGENTS.md": ""})
            base = await eval_content(tree, "RSI-OK")
            challenger = await eval_content(tree, "")
            result = await update(
                tree, VECTORS["benchmark"], base, challenger, self.runtime,
                override={**self.b["override_base"], "acknowledged_regressions": scenario["acknowledged_regressions"]},
            )
            self.assertEqual(result["reasons"], scenario["expected_reasons"])
            self.assertEqual(result["approved"], scenario["expected_approved"])
            self.assertEqual(len(result["regressions"]), scenario["expected_regression_count"])
        tree = CandidateTree({"AGENTS.md": ""})
        base = await eval_content(tree, "RSI-OK")
        challenger = await eval_content(tree, "")
        full = await update(
            tree, VECTORS["benchmark"], base, challenger, self.runtime,
            override={**self.b["override_base"], "acknowledged_regressions": self.b["override_full_ack"]["acknowledged_regressions"]},
        )
        self.assertEqual(full["approved"], self.b["override_full_ack"]["expected_approved"])
        self.assertEqual(full["proof"]["gate_decision"], self.b["override_full_ack"]["expected_gate_decision"])

    async def test_runs_reject_bool_and_fraction_but_accept_integer_float(self):
        for scenario in (self.b["runs_bool"], self.b["runs_fraction"]):
            tree = CandidateTree({"AGENTS.md": ""})
            record = await evaluate(
                VECTORS["benchmark"], tree.get(1), Rollout(), Evaluator(),
                runs_per_case=scenario["runs_per_case"],
            )
            self.assertEqual(record["failure_code"], scenario["expected_failure_code"])
            self.assertIsNone(record["metrics"])
            self.assertIsNone(record["evaluation_id"])
        tree = CandidateTree({"AGENTS.md": ""})
        record = await evaluate(
            VECTORS["benchmark"], tree.get(1), Rollout(), Evaluator(),
            runs_per_case=self.b["runs_float_integer"]["runs_per_case"],
        )
        self.assertEqual(record["runs_per_case"], self.b["runs_float_integer"]["expected_runs_per_case"])
        self.assertEqual(record["evaluation_id"], self.b["runs_float_integer"]["expected_evaluation_id"])

    async def test_best_tie_breaks_to_older_after_shuffled_restore(self):
        tree = CandidateTree({"AGENTS.md": ""})
        await eval_content(tree, "RSI-OK")
        await eval_content(tree, "RSI-OK")
        json_tree = tree.to_json()
        json_tree["candidates"].reverse()
        restored = CandidateTree.from_json(json_tree)
        expected = self.b["best_tie_shuffled"]["expected_best_version"]
        self.assertEqual(restored.best()["version"], expected)
        self.assertEqual(tree.best()["version"], expected)

    async def test_fractional_seed_truncates_like_touint32(self):
        case = self.b["rng_fractional_seed"]
        rng = mulberry32(case["seed"])
        self.assertEqual([rng() for _ in case["values"]], case["values"])

    async def test_decimal_seed_matches_the_integer_stream(self):
        rng = mulberry32(Decimal("7"))
        self.assertEqual([rng() for _ in VECTORS["rng"]["values"]], VECTORS["rng"]["values"])

    async def test_extra_case_fields_never_reach_the_rollout(self):
        s = self.b["rubric_isolation"]
        seen = {}

        class CapturingRollout:
            async def run(self, input):
                seen[input["case"]["id"]] = input["case"]
                output = input["files"].get("AGENTS.md", "")
                return {
                    "output": output,
                    "cost_usd": 0.001 * len(output),
                    "duration_ms": 10,
                    "tokens": {"input": 100, "output": 20},
                }

        tree = CandidateTree({"AGENTS.md": "RSI-OK"})
        await evaluate(s["benchmark"], tree.get(1), CapturingRollout(), Evaluator(), runs_per_case=2)
        self.assertEqual(seen, s["expected_case_inputs"])

    async def test_incomplete_per_case_evidence_refuses(self):
        s = self.b["incomplete_evidence"]
        mutations = [
            lambda r: {**r, "per_case": []},
            lambda r: {**r, "per_case": [r["per_case"][0], r["per_case"][0]]},
            lambda r: {**r, "per_case": [{**e, "scores": e["scores"][:1]} for e in r["per_case"]]},
        ]
        for mutate in mutations:
            tree = CandidateTree({"AGENTS.md": ""})
            base = await eval_content(tree, s["baseline_content"])
            challenger = await eval_content(tree, s["challenger_content"])
            result = await update(
                tree, VECTORS["benchmark"], base, mutate(challenger), self.runtime
            )
            self.assertEqual(result["reasons"], s["expected_reasons"])
            self.assertEqual(result["approved"], s["expected_approved"])
        tree = CandidateTree({"AGENTS.md": ""})
        base = await eval_content(tree, s["baseline_content"])
        challenger = await eval_content(tree, s["challenger_content"])
        result = await update(
            tree, VECTORS["benchmark"], {**base, "per_case": []}, challenger, self.runtime
        )
        self.assertEqual(result["reasons"], s["expected_reasons"])

    async def test_rollback_scope_root_and_approved_only(self):
        s = self.b["rollback_scope"]
        tree = CandidateTree({"AGENTS.md": ""})
        base = await eval_root(tree)
        challenger = await eval_content(tree, s["approved_content"])
        result = await update(tree, VECTORS["benchmark"], base, challenger, self.runtime)
        self.assertTrue(result["approved"])
        await eval_content(tree, s["evaluated_only_content"])
        with self.assertRaises(ValueError) as caught:
            tree.rollback_to(3)
        self.assertEqual(str(caught.exception), s["expected_refusal"])
        self.assertEqual(tree.current()["version"], s["expected_current_after_refusal"])
        tree.rollback_to(1)
        self.assertEqual(tree.current()["version"], s["expected_current_at_root"])
        tree.rollback_to(2)
        self.assertEqual(tree.current()["version"], s["expected_current_at_approved"])

    async def test_inconsistent_evidence_refuses(self):
        s = self.b["inconsistent_evidence"]
        tree = CandidateTree({"AGENTS.md": ""})
        base = await eval_content(tree, s["baseline_content"])
        challenger = await eval_content(tree, s["challenger_content"])
        lifted = {
            **challenger,
            "per_case": [
                {**e, "mean": s["tampered_mean"]} if e["case_id"] == s["tampered_case_id"] else e
                for e in challenger["per_case"]
            ],
        }
        result = await update(tree, VECTORS["benchmark"], base, lifted, self.runtime)
        self.assertEqual(result["reasons"], s["expected_reasons"])
        self.assertEqual(result["approved"], s["expected_approved"])
        self.assertEqual(tree.current()["version"], s["expected_current_version"])

    async def test_inconsistent_evidence_refuses_a_resealed_id(self):
        s = self.b["inconsistent_evidence_resealed_id"]
        tree = CandidateTree({"AGENTS.md": ""})
        base = await eval_root(tree)
        challenger = await eval_content(tree, s["challenger_content"])
        lifted_metrics = {**challenger["metrics"], "score": challenger["metrics"]["score"] + s["score_lift"]}
        resealed = {
            **challenger,
            "metrics": lifted_metrics,
            "evaluation_id": evaluation_id(
                challenger["benchmark_content_sha256"],
                challenger["bundle_sha256"],
                challenger["agent_state_version"],
                challenger["runs_per_case"],
                lifted_metrics,
            ),
        }
        result = await update(tree, VECTORS["benchmark"], base, resealed, self.runtime)
        self.assertEqual(result["reasons"], s["expected_reasons"])
        self.assertEqual(result["approved"], s["expected_approved"])

    async def test_candidate_mismatch_leaves_the_unevaluated_version_alone(self):
        s = self.b["candidate_mismatch"]
        a = CandidateTree({"AGENTS.md": s["root_content"]})
        a_root = await eval_root(a)
        a.commit(1, {"AGENTS.md": s["unevaluated_content"]})
        other = CandidateTree({"AGENTS.md": s["root_content"]})
        foreign = await eval_content(other, s["foreign_content"])
        result = await update(a, VECTORS["benchmark"], a_root, foreign, self.runtime)
        self.assertEqual(result["reasons"], s["expected_reasons"])
        self.assertEqual(result["approved"], s["expected_approved"])
        self.assertEqual(a.current()["version"], s["expected_current_version"])
        self.assertEqual(a.get(2)["status"], s["expected_challenger_status"])
        self.assertIsNone(a.get(2)["reject_reason"])

    async def test_root_reject_is_atomic(self):
        s = self.b["root_reject_atomic"]
        tree = CandidateTree({"AGENTS.md": s["root_content"]})
        root = await eval_root(tree)
        result = await update(tree, VECTORS["benchmark"], root, root, self.runtime)
        self.assertEqual(result["reasons"], s["expected_gate_reasons"])
        self.assertEqual(result["approved"], s["expected_gate_approved"])
        with self.assertRaises(ValueError) as caught:
            tree.reject(1, "no")
        self.assertEqual(str(caught.exception), s["expected_refusal"])
        self.assertEqual(tree.get(1)["status"], s["expected_root_status"])
        self.assertIsNone(tree.get(1)["reject_reason"])
        self.assertEqual(tree.current()["version"], s["expected_current_version"])

    async def test_mutation_copy_protects_the_parent(self):
        s = self.b["mutation_copy"]
        tree = CandidateTree(s["root_files"])

        class Corrupting:
            async def propose(self, input):
                input["parent"]["files"]["AGENTS.md"] = "corrupted"
                return {"AGENTS.md": "child"}

        candidates = await sample(tree, Corrupting(), ExperienceBank(), seed=s["seed"], round=1)
        self.assertEqual(tree.get(1)["files"], s["expected_root_files"])
        self.assertEqual(candidates[0]["files"], s["expected_child_files"])

    async def test_lesson_copy_protects_the_bank(self):
        s = self.b["lesson_copy"]
        tree = CandidateTree({"AGENTS.md": "root"})
        bank = ExperienceBank()
        await bank.append(s["lesson"])

        class Corrupting:
            async def propose(self, input):
                input["lessons"][0]["text"] = s["mutated_text"]
                raise RuntimeError("proposal failed")

        with self.assertRaises(RuntimeError):
            await sample(tree, Corrupting(), bank, seed=s["seed"], round=1)
        self.assertEqual(bank.list(), [s["expected_entry"]])
        again = await bank.append(dict(s["lesson"]))
        self.assertEqual(again, s["expected_entry"])
        self.assertEqual(bank.list(), [s["expected_entry"]])

    async def test_rollout_copy_protects_the_evaluated_snapshot(self):
        s = self.b["evaluation_copy"]
        tree = CandidateTree({"AGENTS.md": s["root_content"]})
        seen = []

        class Corrupting:
            async def run(self, input):
                seen.append(input["files"].get("AGENTS.md"))
                input["files"]["AGENTS.md"] = "corrupted"
                raise RuntimeError("session crashed")

        record = await evaluate(
            VECTORS["benchmark"],
            tree.current(),
            Corrupting(),
            Evaluator(),
            runs_per_case=s["runs_per_case"],
            concurrency=1,
        )
        self.assertEqual(record["failure_code"], s["expected_failure_code"])
        self.assertEqual(len(record["failed_runs"]), s["expected_failed_runs"])
        self.assertEqual(seen, [s["expected_seen_content"]] * s["expected_failed_runs"])
        self.assertEqual(tree.get(1)["files"], s["expected_root_files"])

    async def test_root_is_never_rejected_even_when_not_current(self):
        s = self.b["root_reject_when_not_current"]
        tree = CandidateTree({"AGENTS.md": s["root_content"]})
        base = await eval_root(tree)
        challenger = await eval_content(tree, s["approved_content"])
        approved = await update(tree, VECTORS["benchmark"], base, challenger, self.runtime)
        self.assertTrue(approved["approved"])
        self.assertEqual(tree.current()["version"], s["expected_current_before_reject"])
        with self.assertRaises(ValueError) as caught:
            tree.reject(1, "retire")
        self.assertEqual(str(caught.exception), s["expected_refusal"])
        self.assertEqual(tree.get(1)["status"], s["expected_root_status"])
        self.assertIsNone(tree.get(1)["reject_reason"])
        self.assertEqual(tree.current()["version"], s["expected_current_before_reject"])
        tree.reject(s["expected_rejected_version"], "withdraw")
        self.assertEqual(tree.current()["version"], s["expected_current_after_reject"])
        self.assertEqual(tree.get(s["expected_rejected_version"])["status"], "rejected")

    async def test_failed_record_refuses(self):
        s = self.b["failed_record_refuses"]
        mutations = [
            lambda r: {**r, "failure_code": "evaluation_failed"},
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
        ]
        for side in ("baseline", "challenger"):
            for mutate in mutations:
                tree = CandidateTree({"AGENTS.md": ""})
                base = await eval_content(tree, s["baseline_content"])
                challenger = await eval_content(tree, s["challenger_content"])
                result = await update(
                    tree,
                    VECTORS["benchmark"],
                    mutate(base) if side == "baseline" else base,
                    mutate(challenger) if side == "challenger" else challenger,
                    self.runtime,
                )
                self.assertEqual(result["reasons"], s["expected_reasons"])
                self.assertEqual(result["approved"], s["expected_approved"])

    async def test_boolean_scores_are_rejected(self):
        s = self.b["boolean_scores"]
        tree = CandidateTree({"AGENTS.md": "RSI-OK"})
        one_case = {**VECTORS["benchmark"], "cases": VECTORS["benchmark"]["cases"][:1]}

        class BooleanEvaluator:
            def __init__(self, score):
                self.score = score

            async def judge(self, input):
                return {"score": self.score}

        for index, value in enumerate(s["judge_values"]):
            record = await evaluate(
                one_case,
                tree.get(1),
                Rollout(),
                BooleanEvaluator(value),
                runs_per_case=s["runs_per_case"],
            )
            self.assertEqual(record["failure_code"], s["expected_failure_code"])
            self.assertIsNone(record["metrics"])
            self.assertIsNone(record["evaluation_id"])
            self.assertEqual(len(record["failed_runs"]), s["runs_per_case"])
            self.assertEqual(
                [failed["reason"] for failed in record["failed_runs"]],
                [s["expected_failure_reasons"][index]] * s["runs_per_case"],
            )
        for scores in s["tampered_score_sets"]:
            for side in ("baseline", "challenger"):
                t = CandidateTree({"AGENTS.md": ""})
                base = await eval_content(t, s["baseline_content"])
                challenger = await eval_content(t, s["challenger_content"])

                def tamper(record):
                    return {
                        **record,
                        "per_case": [
                            {**e, "scores": list(scores)}
                            if e["case_id"] == s["tampered_case_id"]
                            else e
                            for e in record["per_case"]
                        ],
                    }

                result = await update(
                    t,
                    VECTORS["benchmark"],
                    tamper(base) if side == "baseline" else base,
                    tamper(challenger) if side == "challenger" else challenger,
                    self.runtime,
                )
                self.assertEqual(result["reasons"], s["expected_update_reasons"])
                self.assertEqual(result["approved"], s["expected_update_approved"])

    async def test_out_of_range_run_scores_refuse(self):
        s = self.b["invalid_score_refuses"]
        for side in ("baseline", "challenger"):
            tree = CandidateTree({"AGENTS.md": ""})
            base = await eval_content(tree, s["baseline_content"])
            challenger = await eval_content(tree, s["challenger_content"])

            def tamper(record):
                return {
                    **record,
                    "per_case": [
                        {**e, "scores": list(s["tampered_scores"])}
                        if e["case_id"] == s["tampered_case_id"]
                        else e
                        for e in record["per_case"]
                    ],
                }

            result = await update(
                tree,
                VECTORS["benchmark"],
                tamper(base) if side == "baseline" else base,
                tamper(challenger) if side == "challenger" else challenger,
                self.runtime,
            )
            self.assertEqual(result["reasons"], s["expected_reasons"])
            self.assertEqual(result["approved"], s["expected_approved"])

    async def test_negative_usage_cancellation_voids_before_pareto(self):
        s = self.b["negative_usage_cancellation"]
        one_case = {**VECTORS["benchmark"], "cases": VECTORS["benchmark"]["cases"][:1]}
        tree = CandidateTree(s["files"])

        def run_with(input_tokens):
            class UsageRollout:
                async def run(self, inp):
                    return {
                        "output": "ok",
                        "cost_usd": s["cost_usd"],
                        "duration_ms": s["duration_ms"],
                        "tokens": {"input": input_tokens[inp["run_index"]], "output": s["output_tokens"]},
                    }

            return UsageRollout()

        class FixedJudge:
            async def judge(self, inp):
                return {"score": s["score"]}

        baseline = await evaluate(
            one_case, tree.get(1), run_with(s["baseline_input_tokens"]), FixedJudge(),
            runs_per_case=s["runs_per_case"], concurrency=1,
        )
        v2 = tree.commit(1, s["files"])
        challenger = await evaluate(
            one_case, v2, run_with(s["challenger_input_tokens"]), FixedJudge(),
            runs_per_case=s["runs_per_case"], concurrency=1,
        )
        self.assertEqual(challenger["failure_code"], s["expected_failure_code"])
        self.assertIsNone(challenger["metrics"])
        self.assertIsNone(challenger["evaluation_id"])
        self.assertEqual([f["run_index"] for f in challenger["failed_runs"]], s["expected_failed_run_indices"])

        gated = await update(tree, one_case, baseline, challenger, self.runtime, gate_policy="pareto")
        self.assertFalse(gated["approved"])
        self.assertEqual(gated["reasons"], s["expected_update_reasons"])
        self.assertEqual(tree.current()["version"], s["expected_current_version"])

        v3 = tree.commit(1, s["files"])
        control = await evaluate(
            one_case, v3, run_with(s["control_input_tokens"]), FixedJudge(),
            runs_per_case=s["runs_per_case"], concurrency=1,
        )
        self.assertIsNone(control["failure_code"])
        control_gated = await update(tree, one_case, baseline, control, self.runtime, gate_policy="pareto")
        self.assertFalse(control_gated["approved"])
        self.assertEqual(control_gated["reasons"], s["expected_control_reasons"])
        self.assertEqual(tree.current()["version"], s["expected_current_version"])

    async def test_null_cost_usage_voids_without_type_error_or_judge(self):
        s = self.b["null_cost_usage"]
        one_case = {**VECTORS["benchmark"], "cases": VECTORS["benchmark"]["cases"][:1]}
        tree = CandidateTree(s["files"])
        judge_calls = 0

        class NullCostRollout:
            async def run(self, inp):
                return {
                    "output": "ok",
                    "cost_usd": s["cost_usd"],
                    "duration_ms": s["duration_ms"],
                    "tokens": dict(s["tokens"]),
                }

        class CountingJudge:
            async def judge(self, inp):
                nonlocal judge_calls
                judge_calls += 1
                return {"score": s["score"]}

        record = await evaluate(
            one_case, tree.get(1), NullCostRollout(), CountingJudge(),
            runs_per_case=s["runs_per_case"], concurrency=1,
        )
        self.assertEqual(record["failure_code"], s["expected_failure_code"])
        self.assertIsNone(record["metrics"])
        self.assertIsNone(record["evaluation_id"])
        self.assertEqual(len(record["failed_runs"]), s["expected_failed_runs"])
        self.assertEqual(judge_calls, s["expected_judge_calls"])

    async def test_tampered_negative_usage_resealed_refuses_atomically(self):
        s = self.b["tampered_negative_usage_resealed"]
        for mut in s["mutations"]:
            field, value = mut["field"], mut["value"]
            with self.subTest(field=field, value=value):
                tree = CandidateTree({"AGENTS.md": ""})
                base = await eval_content(tree, s["baseline_content"])
                challenger = await eval_content(tree, s["challenger_content"])
                before = tree.to_json()
                tampered = json.loads(json.dumps(challenger))
                if field == "tokens.input":
                    tampered["metrics"]["tokens"]["input"] = value
                elif field == "tokens.output":
                    tampered["metrics"]["tokens"]["output"] = value
                else:
                    tampered["metrics"][field] = value
                tampered["evaluation_id"] = evaluation_id(
                    tampered["benchmark_content_sha256"],
                    tampered["bundle_sha256"],
                    tampered["agent_state_version"],
                    tampered["runs_per_case"],
                    tampered["metrics"],
                )
                result = await update(
                    tree, VECTORS["benchmark"], base, tampered, self.runtime, gate_policy="pareto",
                )
                self.assertEqual(result["approved"], s["expected_approved"])
                self.assertEqual(result["reasons"], s["expected_reasons"])
                self.assertEqual(tree.to_json(), before)

    async def test_stddev_parity_and_invalid_failed_runs_vector(self):
        s = self.b["stddev_parity_and_failed_runs"]
        one_case = {**VECTORS["benchmark"], "cases": VECTORS["benchmark"]["cases"][:1]}
        tree = CandidateTree({"AGENTS.md": "baseline"})
        v2 = tree.commit(1, {"AGENTS.md": "challenger"})

        def make_rollout(in_tok):
            class R:
                async def run(self, inp):
                    return {
                        "output": "ok",
                        "cost_usd": s["cost_usd"],
                        "duration_ms": s["duration_ms"],
                        "tokens": {"input": in_tok, "output": s["output_tokens"]},
                    }

            return R()

        class ScoreJudge:
            async def judge(self, inp):
                return {"score": s["scores"][inp["run_index"]]}

        baseline = await evaluate(
            one_case,
            tree.get(1),
            make_rollout(s["baseline_input_tokens"]),
            ScoreJudge(),
            runs_per_case=s["runs_per_case"],
            concurrency=1,
        )
        challenger = await evaluate(
            one_case,
            v2,
            make_rollout(s["challenger_input_tokens"]),
            ScoreJudge(),
            runs_per_case=s["runs_per_case"],
            concurrency=1,
        )
        self.assertEqual(baseline["evaluation_id"], s["expected_baseline_evaluation_id"])
        self.assertEqual(challenger["evaluation_id"], s["expected_challenger_evaluation_id"])
        self.assertEqual(challenger["per_case"][0]["stddev"], s["expected_stddev"])

        before = tree.to_json()
        tampered_stddev = {
            **challenger,
            "per_case": [{**challenger["per_case"][0], "stddev": s["tampered_stddev"]}],
        }
        tampered_res = await update(
            tree, one_case, baseline, tampered_stddev, self.runtime, gate_policy="pareto"
        )
        self.assertFalse(tampered_res["approved"])
        self.assertEqual(tampered_res["reasons"], ["inconsistent_evidence"])
        self.assertEqual(tree.to_json(), before)

        invalid_failed = {
            **challenger,
            "evaluation_id": None,
            "metrics": None,
            "per_case": [],
            "failure_code": "evaluation_failed",
            "failed_runs": s["invalid_failed_runs"],
        }
        invalid_res = await update(
            tree, one_case, baseline, invalid_failed, self.runtime, gate_policy="pareto"
        )
        self.assertFalse(invalid_res["approved"])
        self.assertEqual(invalid_res["reasons"], ["incomplete_matrix"])
        self.assertEqual(tree.to_json(), before)

        approved = await update(
            tree, one_case, baseline, challenger, self.runtime, gate_policy="pareto"
        )
        self.assertTrue(approved["approved"])
        self.assertEqual(approved["proof"]["proof_sha256"], s["expected_proof_sha256"])


if __name__ == "__main__":
    unittest.main()