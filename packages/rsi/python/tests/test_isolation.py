"""Reference isolation across the public boundaries, mirroring the TypeScript suite (findings 1-6).

- Given a caller's detached candidate, When a rollout edits it after the first run, Then every
  cell scores the entry snapshot (serial and concurrent), the sealed hash matches the tree, and
  the gate refuses the no-improvement challenger.
- Given an approved challenger, When a caller edits a returned, exported or restored candidate or
  record (nested files, scores, metrics, tokens), Then internal state is untouched and rollback
  still matches the original files and score.
- Given two proposals that each edit their history, When sample runs, Then the baseline and the
  sibling see the original metrics, no failed_runs diagnostic reaches the mutation port, and a
  reflector that edits or throws on its input cannot reach the loop's evaluation or the tree.
- Given a runtime that fails JCS, When update approves, Then it throws before promotion: current,
  effective, evaluations and rollback stay consistent and the approval is retryable.
- Given a lesson appended as content, a full entry, and an old id with changed text, When the bank
  stores and restores them, Then identity uses only the three content fields.
- Given runs spelled 2.0, When evaluate and the gate recompute the ID, Then it equals the integer
  2 ID; boolean and fractional runs stay rejected.
"""

import unittest

from rsi_simple import CandidateTree, ExperienceBank, evaluate, reflexion_loop, sample, update
from rsi_simple.canonical import state_sha256

BENCHMARK = {
    "id": "synthetic-report",
    "status": "published",
    "cases": [
        {"id": "CASE-001", "prompt": "Write the alpha report."},
        {"id": "CASE-002", "prompt": "Write the beta report."},
    ],
}
RUNTIME = {"provider": "custom", "model_id": "claude-4-8"}
LESSON = "Add RSI-GOOD-A and RSI-GOOD-B to AGENTS.md."
GOOD = "RSI-GOOD-A RSI-GOOD-B"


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


class LessonMutation:
    async def propose(self, input):
        base = input["parent"]["files"].get("AGENTS.md", "")
        knows = any("RSI-GOOD-A" in lesson["text"] for lesson in input["lessons"])
        content = f"{base} RSI-GOOD-A RSI-GOOD-B" if knows and "RSI-GOOD-A" not in base else base
        return {"AGENTS.md": content}


async def eval_content(tree, content):
    candidate = tree.commit(tree.current()["version"], {"AGENTS.md": content})
    record = await evaluate(BENCHMARK, candidate, Rollout(), Evaluator(), runs_per_case=2)
    tree.attach_evaluation(record)
    return record


class TestEvaluateSnapshot(unittest.IsolatedAsyncioTestCase):
    async def _run(self, concurrency):
        tree = CandidateTree({"AGENTS.md": "RSI-OK"})
        stored = tree.commit(1, {"AGENTS.md": "RSI-OK"})
        caller = {**stored, "files": dict(stored["files"])}

        class MutatingRollout:
            async def run(self, input):
                output = input["files"].get("AGENTS.md", "")
                if input["run_index"] == 0:
                    caller["files"]["AGENTS.md"] = GOOD
                return {"output": output, "cost_usd": 0.001 * len(output), "duration_ms": 10, "tokens": {"input": 100, "output": 20}}

        challenger = await evaluate(BENCHMARK, caller, MutatingRollout(), Evaluator(), runs_per_case=2, concurrency=concurrency)
        for entry in challenger["per_case"]:
            self.assertEqual(entry["scores"], [50, 50])
        self.assertEqual(challenger["metrics"]["score"], 50)
        self.assertEqual(challenger["agent_state_sha256"], state_sha256({"AGENTS.md": "RSI-OK"}))
        self.assertEqual(tree.get(2)["files"]["AGENTS.md"], "RSI-OK")
        baseline = await evaluate(BENCHMARK, tree.get(1), Rollout(), Evaluator(), runs_per_case=2)
        tree.attach_evaluation(baseline)
        tree.attach_evaluation(challenger)
        result = await update(tree, BENCHMARK, baseline, challenger, RUNTIME)
        self.assertFalse(result["approved"])
        self.assertIn("score_did_not_improve", result["reasons"])
        self.assertEqual(tree.current()["version"], 1)

    async def test_serial_snapshot_is_stable(self):
        await self._run(1)

    async def test_concurrent_snapshot_is_stable(self):
        await self._run(4)


class TestTreeBoundaryIsolation(unittest.IsolatedAsyncioTestCase):
    async def test_returned_exported_and_restored_values_are_detached(self):
        tree = CandidateTree({"AGENTS.md": "RSI-OK"})
        baseline = await evaluate(BENCHMARK, tree.get(1), Rollout(), Evaluator(), runs_per_case=2)
        tree.attach_evaluation(baseline)
        challenger = await eval_content(tree, GOOD)
        approved = await update(tree, BENCHMARK, baseline, challenger, RUNTIME)
        self.assertTrue(approved["approved"])

        tree.get(2)["files"]["AGENTS.md"] = "edited-get"
        tree.current()["files"]["AGENTS.md"] = "edited-current"
        tree.lineage(2)[1]["files"]["AGENTS.md"] = "edited-lineage"
        tree.best()["files"]["AGENTS.md"] = "edited-best"
        returned = tree.evaluation_of(2)
        returned["per_case"][0]["scores"][0] = 0
        returned["metrics"]["tokens"]["input"] = 0
        self.assertEqual(tree.get(2)["files"]["AGENTS.md"], GOOD)
        self.assertEqual(tree.evaluation_of(2)["per_case"][0]["scores"], [100, 100])
        self.assertEqual(tree.evaluation_of(2)["metrics"]["tokens"]["input"], 400)

        tampered = {**challenger, "metrics": {**challenger["metrics"], "score": 0}}
        tree.attach_evaluation(tampered)
        tampered["metrics"]["score"] = 999
        self.assertEqual(tree.evaluation_of(2)["metrics"]["score"], 0)
        tree.attach_evaluation(challenger)

        tree.rollback_to(1)
        export_json = tree.to_json()
        export_json["candidates"][1]["files"]["AGENTS.md"] = "edited-export"
        export_json["evaluations"]["v2"]["per_case"][0]["scores"][0] = 0
        export_json["evaluations"]["v2"]["metrics"]["score"] = 0
        tree.rollback_to(2)
        self.assertEqual(tree.current()["files"]["AGENTS.md"], GOOD)
        self.assertEqual(tree.evaluation_of(2)["metrics"]["score"], 100)
        self.assertEqual(tree.evaluation_of(2)["per_case"][0]["scores"], [100, 100])

        source = tree.to_json()
        restored = CandidateTree.from_json(source)
        source["candidates"][1]["files"]["AGENTS.md"] = "edited-source"
        source["evaluations"]["v2"]["metrics"]["score"] = 0
        self.assertEqual(restored.get(2)["files"]["AGENTS.md"], GOOD)
        self.assertEqual(restored.evaluation_of(2)["metrics"]["score"], 100)


class TestSampleHistoryAndReflectorIsolation(unittest.IsolatedAsyncioTestCase):
    async def test_proposals_get_independent_metrics_and_no_failed_runs(self):
        tree = CandidateTree({"AGENTS.md": "RSI-OK"})
        bank = ExperienceBank()
        metrics = {"score": 50, "cost_usd": 0.01, "duration_ms": 20, "tokens": {"input": 200, "output": 40}}
        history = [{"agent_state_version": "v1", "metrics": {**metrics, "tokens": dict(metrics["tokens"])}}]
        seen = []

        class MutatingMutation:
            async def propose(self, input):
                seen.append(input["history"][0]["metrics"]["score"])
                input["history"][0]["metrics"]["score"] = 0
                input["history"][0]["metrics"]["tokens"]["input"] = 0
                return {"AGENTS.md": GOOD}

        await sample(tree, MutatingMutation(), bank, seed=1, round=1, count=2, concurrency=1, history=history)
        self.assertEqual(seen, [50, 50])
        self.assertEqual(history[0]["metrics"]["score"], 50)
        self.assertEqual(history[0]["metrics"]["tokens"]["input"], 200)

        void_history = [
            {
                "agent_state_version": "v1",
                "metrics": None,
                "failed_runs": [{"case_id": "CASE-001", "run_index": 0, "failure_code": "evaluation_failed", "reason": "SECRET-DIAG"}],
            }
        ]
        forwarded = []

        class LeakingMutation:
            async def propose(self, input):
                forwarded.append(input["history"][0].get("failed_runs"))
                assert input["history"][0]["metrics"] is None
                return {"AGENTS.md": "RSI-OK"}

        await sample(tree, LeakingMutation(), bank, seed=1, round=1, count=1, history=void_history)
        self.assertEqual(forwarded, [None])
        self.assertEqual(void_history[0]["failed_runs"][0]["reason"], "SECRET-DIAG")

    async def test_reflector_edit_cannot_reach_the_loop_or_the_tree(self):
        tree = CandidateTree({"AGENTS.md": "RSI-OK"})

        class EditingReflector:
            async def reflect(self, input):
                input["evaluation"]["per_case"][0]["scores"][0] = 0
                input["evaluation"]["metrics"]["score"] = 999
                input["evaluation"]["metrics"]["tokens"]["input"] = 0
                return LESSON

        report = await reflexion_loop(
            tree, ExperienceBank(), BENCHMARK, LessonMutation(), EditingReflector(),
            Rollout(), Evaluator(), RUNTIME, rounds=1, seed=7,
        )
        self.assertEqual(report["baseline"]["metrics"]["score"], 50)
        self.assertEqual(report["baseline"]["per_case"][0]["scores"], [50, 50])
        self.assertEqual(tree.evaluation_of(1)["metrics"]["score"], 50)
        self.assertEqual(tree.evaluation_of(1)["metrics"]["tokens"]["input"], 400)

    async def test_reflector_edit_then_throw_leaves_the_tree_untouched(self):
        tree = CandidateTree({"AGENTS.md": "RSI-OK"})

        class ThrowingReflector:
            async def reflect(self, input):
                input["evaluation"]["metrics"]["score"] = 999
                input["evaluation"]["per_case"][0]["scores"][0] = 0
                raise RuntimeError("reflector exploded")

        with self.assertRaises(RuntimeError):
            await reflexion_loop(
                tree, ExperienceBank(), BENCHMARK, LessonMutation(), ThrowingReflector(),
                Rollout(), Evaluator(), RUNTIME, rounds=1, seed=7,
            )
        self.assertEqual(tree.evaluation_of(1)["metrics"]["score"], 50)
        self.assertEqual(tree.evaluation_of(1)["per_case"][0]["scores"], [50, 50])
        self.assertEqual(tree.current()["version"], 1)


class TestProofBeforePromotion(unittest.IsolatedAsyncioTestCase):
    async def test_jcs_hostile_runtime_throws_before_promotion_and_is_retryable(self):
        tree = CandidateTree({"AGENTS.md": "RSI-OK"})
        baseline = await evaluate(BENCHMARK, tree.get(1), Rollout(), Evaluator(), runs_per_case=2)
        tree.attach_evaluation(baseline)
        challenger = await eval_content(tree, GOOD)
        hostile = {**RUNTIME, "extra": float("nan")}
        with self.assertRaises(ValueError):
            await update(tree, BENCHMARK, baseline, challenger, hostile)
        self.assertEqual(tree.current()["version"], 1)
        self.assertNotIn(2, tree.to_json()["effective_versions"])
        self.assertEqual(tree.evaluation_of(2)["metrics"]["score"], 100)
        self.assertEqual(tree.get(2)["status"], "committed")
        tree.rollback_to(1)
        self.assertEqual(tree.current()["version"], 1)
        retry = await update(tree, BENCHMARK, baseline, challenger, RUNTIME)
        self.assertTrue(retry["approved"])
        self.assertIsNotNone(retry["proof"])
        self.assertEqual(tree.current()["version"], 2)


class TestBankContentIdentity(unittest.IsolatedAsyncioTestCase):
    async def test_identity_uses_only_the_three_content_fields(self):
        bank = ExperienceBank()
        content = {"text": "lesson", "agent_state_version": "v1", "benchmark_id": "synthetic-report"}
        first = await bank.append(content)
        again = await bank.append(first)
        self.assertEqual(again, first)
        changed = await bank.append({**first, "text": "other lesson"})
        self.assertNotEqual(changed["id"], first["id"])
        self.assertEqual(len(bank.list()), 2)
        self.assertEqual([e["id"] for e in bank.list()], [first["id"], changed["id"]])
        extra = await bank.append({**content, "id": "stale", "note": "ignored"})
        self.assertEqual(extra, first)
        self.assertEqual(len(bank.list()), 2)
        restored = ExperienceBank.from_json(bank.to_json())
        self.assertEqual(restored.list(), bank.list())


class TestRunsFloatNormalization(unittest.IsolatedAsyncioTestCase):
    async def test_float_runs_match_the_integer_id_and_gate(self):
        tree = CandidateTree({"AGENTS.md": "RSI-OK"})
        int_record = await evaluate(BENCHMARK, tree.get(1), Rollout(), Evaluator(), runs_per_case=2)
        float_record = await evaluate(BENCHMARK, tree.get(1), Rollout(), Evaluator(), runs_per_case=2.0)
        self.assertEqual(float_record["runs_per_case"], 2)
        self.assertEqual(float_record["evaluation_id"], int_record["evaluation_id"])

        baseline = await evaluate(BENCHMARK, tree.get(1), Rollout(), Evaluator(), runs_per_case=2)
        tree.attach_evaluation(baseline)
        challenger = await eval_content(tree, GOOD)
        float_challenger = {**challenger, "runs_per_case": 2.0}
        tree.attach_evaluation(float_challenger)
        result = await update(tree, BENCHMARK, baseline, float_challenger, RUNTIME)
        self.assertTrue(result["approved"])
        self.assertEqual(result["reasons"], [])

    async def test_bool_and_fraction_runs_stay_rejected(self):
        tree = CandidateTree({"AGENTS.md": "RSI-OK"})
        for runs in (True, 0.5):
            record = await evaluate(BENCHMARK, tree.get(1), Rollout(), Evaluator(), runs_per_case=runs)
            self.assertEqual(record["failure_code"], "invalid_request")
            self.assertIsNone(record["evaluation_id"])


if __name__ == "__main__":
    unittest.main()