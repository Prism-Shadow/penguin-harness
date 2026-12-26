"""Reflexion lesson-path behavior, mirroring the TypeScript suite's marker scenarios.

- Given a judge that throws a marked diagnostic during the baseline, When the Reflexion loop
  runs, Then the host still reads the diagnostic from the report and the tree, but reflect is
  never called, the bank stays empty and no proposal sees the marker.
- Given a complete evaluation and a marked lesson, When the loop runs, Then the lesson is
  banked before the proposal reads it and the improvement is approved.
"""

import unittest

from rsi_simple import CandidateTree, ExperienceBank, reflexion_loop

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


class ExplodingEvaluator:
    def __init__(self, marker):
        self.marker = marker

    async def judge(self, input):
        raise RuntimeError(f"judge exploded: {self.marker}")


class LessonMutation:
    def __init__(self):
        self.seen_lessons = []

    async def propose(self, input):
        self.seen_lessons.append([lesson["text"] for lesson in input["lessons"]])
        base = input["parent"]["files"].get("AGENTS.md", "")
        knows = any("RSI-GOOD-A" in lesson["text"] for lesson in input["lessons"])
        content = f"{base} RSI-GOOD-A RSI-GOOD-B" if knows and "RSI-GOOD-A" not in base else base
        return {"AGENTS.md": content}


class QuotingReflector:
    """Would bank the raw diagnostics if the loop ever handed it a void evaluation."""

    def __init__(self):
        self.calls = []

    async def reflect(self, input):
        self.calls.append(input)
        reasons = "; ".join(run["reason"] for run in input["evaluation"]["failed_runs"])
        return f"Lesson quoting {reasons}"


class MarkedReflector:
    def __init__(self, marker):
        self.marker = marker
        self.calls = []

    async def reflect(self, input):
        self.calls.append(input)
        return f"{self.marker}: {LESSON}"


class TestReflexionDiagnostics(unittest.IsolatedAsyncioTestCase):
    async def test_void_baseline_diagnostics_stay_with_the_host(self):
        marker = "RSI-DIAG-SECRET"
        tree = CandidateTree({"AGENTS.md": ""})
        bank = ExperienceBank()
        mutation = LessonMutation()
        reflector = QuotingReflector()
        report = await reflexion_loop(
            tree,
            bank,
            BENCHMARK,
            mutation,
            reflector,
            Rollout(),
            ExplodingEvaluator(marker),
            RUNTIME,
            rounds=2,
            seed=7,
        )
        # The host still reads the raw diagnostic from the report and from the tree's record.
        self.assertEqual(report["baseline"]["failure_code"], "evaluation_failed")
        self.assertIsNone(report["baseline"]["metrics"])
        self.assertEqual(len(report["baseline"]["failed_runs"]), 4)
        self.assertTrue(all(marker in run["reason"] for run in report["baseline"]["failed_runs"]))
        self.assertTrue(all(marker in run["reason"] for run in tree.evaluation_of(1)["failed_runs"]))
        # The lesson path never sees it: no reflection, no banked entry, no proposal reads it.
        self.assertEqual(reflector.calls, [])
        self.assertEqual(bank.list(), [])
        self.assertEqual(len(mutation.seen_lessons), 2)
        self.assertTrue(all(lessons == [] for lessons in mutation.seen_lessons))
        self.assertTrue(all("lesson" not in round for round in report["rounds"]))
        self.assertTrue(
            all("incomplete_matrix" in round["candidates"][0]["reasons"] for round in report["rounds"])
        )
        self.assertEqual(report["best_version"], 1)
        self.assertIsNone(report["best_metrics"])
        self.assertEqual(tree.get(2)["status"], "rejected")
        self.assertEqual(tree.get(3)["status"], "rejected")

    async def test_complete_evaluation_still_banks_and_proposes_the_marked_lesson(self):
        marker = "RSI-LESSON-MARKER"
        tree = CandidateTree({"AGENTS.md": ""})
        bank = ExperienceBank()
        mutation = LessonMutation()
        reflector = MarkedReflector(marker)
        report = await reflexion_loop(
            tree,
            bank,
            BENCHMARK,
            mutation,
            reflector,
            Rollout(),
            Evaluator(),
            RUNTIME,
            rounds=1,
            seed=7,
        )
        self.assertEqual(len(reflector.calls), 1)
        self.assertIn(marker, report["rounds"][0]["lesson"])
        self.assertIn(marker, bank.list()[0]["text"])
        self.assertIn(marker, mutation.seen_lessons[0][0])
        self.assertTrue(report["rounds"][0]["candidates"][0]["approved"])
        self.assertEqual(report["best_metrics"]["score"], 100)


if __name__ == "__main__":
    unittest.main()