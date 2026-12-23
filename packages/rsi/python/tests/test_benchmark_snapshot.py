"""evaluate snapshots the benchmark at entry, mirroring the TypeScript suite (comment 7988915575).

- Given v1 and v2 with identical files and one case whose prompt is "0", When a rollout edits the
  caller's prompt to "100" after the first run and the caller restores it before update, Then both
  versions score [0,0], the digest and case identity match an unmodified control, update refuses
  and v1 stays current — serial and concurrent.
- Given several cases, When a rollout edits a prompt, a case id, the benchmark id, or adds, removes
  or reorders cases mid-run, Then the record keeps the entry benchmark id, case ids and order,
  scores the entry prompts, and seals the entry digest.
- Given a genuinely better candidate, When the benchmark is snapshotted, Then normal improvement
  still promotes.
"""

import unittest

from rsi_simple import CandidateTree, evaluate, update

RUNTIME = {"provider": "custom", "model_id": "m"}
FILES = {"AGENTS.md": "x"}


class NumericJudge:
    async def judge(self, input):
        return {"score": float(input["output"])}


class Echo:
    """Echoes the prompt it receives; mutate edits the caller's live benchmark after the read."""

    def __init__(self, benchmark, mutate=None):
        self.benchmark = benchmark
        self.mutate = mutate

    async def run(self, input):
        output = input["case"]["prompt"]
        if self.mutate is not None:
            self.mutate(input["run_index"], input["case"]["id"])
        return {"output": output, "cost_usd": 0.001, "duration_ms": 1, "tokens": {"input": 1, "output": 1}}


class FileRollout:
    async def run(self, input):
        output = input["files"].get("AGENTS.md", "")
        return {"output": output, "cost_usd": 0.001, "duration_ms": 1, "tokens": {"input": 1, "output": 1}}


def fresh_benchmark():
    return {"id": "B", "status": "published", "cases": [{"id": "C1", "prompt": "0"}]}


class TestBenchmarkSnapshot(unittest.IsolatedAsyncioTestCase):
    async def _prompt_edit(self, concurrency):
        benchmark = fresh_benchmark()
        tree = CandidateTree(FILES)
        v2 = tree.commit(1, FILES)
        baseline = await evaluate(benchmark, tree.get(1), Echo(benchmark), NumericJudge(), runs_per_case=2, concurrency=1)

        def mutate(run_index, case_id):
            if run_index == 0:
                benchmark["cases"][0]["prompt"] = "100"

        challenger = await evaluate(benchmark, v2, Echo(benchmark, mutate), NumericJudge(), runs_per_case=2, concurrency=concurrency)
        benchmark["cases"][0]["prompt"] = "0"  # restore before update, as the reviewer did

        control = await evaluate(fresh_benchmark(), v2, Echo(fresh_benchmark()), NumericJudge(), runs_per_case=2, concurrency=1)
        self.assertEqual(baseline["per_case"][0]["scores"], [0, 0])
        self.assertEqual(challenger["per_case"][0]["scores"], [0, 0])
        self.assertEqual(challenger["benchmark_content_sha256"], control["benchmark_content_sha256"])
        self.assertEqual(challenger["benchmark_id"], "B")
        self.assertEqual([c["case_id"] for c in challenger["per_case"]], ["C1"])

        tree.attach_evaluation(baseline)
        tree.attach_evaluation(challenger)
        result = await update(tree, benchmark, baseline, challenger, RUNTIME)
        self.assertFalse(result["approved"])
        self.assertIn("score_did_not_improve", result["reasons"])
        self.assertEqual(tree.current()["version"], 1)

    async def test_prompt_edit_serial(self):
        await self._prompt_edit(1)

    async def test_prompt_edit_concurrent(self):
        await self._prompt_edit(4)

    async def test_entry_id_case_ids_order_and_prompts_survive_full_edit(self):
        benchmark = {
            "id": "B",
            "status": "published",
            "cases": [{"id": "C1", "prompt": "0"}, {"id": "C2", "prompt": "0"}],
        }
        tree = CandidateTree(FILES)
        v2 = tree.commit(1, FILES)

        def mutate(run_index, case_id):
            if run_index == 0 and case_id == "C1":
                benchmark["id"] = "HACKED"
                benchmark["cases"][0]["prompt"] = "100"
                benchmark["cases"][0]["id"] = "X1"
                benchmark["cases"].append({"id": "C3", "prompt": "100"})
                benchmark["cases"].reverse()

        record = await evaluate(benchmark, v2, Echo(benchmark, mutate), NumericJudge(), runs_per_case=2, concurrency=1)
        control_benchmark = {
            "id": "B",
            "status": "published",
            "cases": [{"id": "C1", "prompt": "0"}, {"id": "C2", "prompt": "0"}],
        }
        control = await evaluate(control_benchmark, v2, Echo(control_benchmark), NumericJudge(), runs_per_case=2, concurrency=1)
        self.assertEqual(record["benchmark_id"], "B")
        self.assertEqual([c["case_id"] for c in record["per_case"]], ["C1", "C2"])
        for entry in record["per_case"]:
            self.assertEqual(entry["scores"], [0, 0])
        self.assertEqual(record["benchmark_content_sha256"], control["benchmark_content_sha256"])

    async def test_remove_and_reorder_cases_mid_run_concurrent(self):
        benchmark = {
            "id": "B",
            "status": "published",
            "cases": [{"id": "C1", "prompt": "0"}, {"id": "C2", "prompt": "50"}, {"id": "C3", "prompt": "100"}],
        }
        tree = CandidateTree(FILES)
        v2 = tree.commit(1, FILES)

        def mutate(run_index, case_id):
            if run_index == 0 and case_id == "C1":
                del benchmark["cases"][1]  # drop C2
                benchmark["cases"].reverse()  # reorder the rest
                benchmark["cases"][0]["prompt"] = "100"  # edit a surviving prompt

        record = await evaluate(benchmark, v2, Echo(benchmark, mutate), NumericJudge(), runs_per_case=2, concurrency=4)
        self.assertEqual([c["case_id"] for c in record["per_case"]], ["C1", "C2", "C3"])
        self.assertEqual(record["per_case"][0]["scores"], [0, 0])
        self.assertEqual(record["per_case"][1]["scores"], [50, 50])
        self.assertEqual(record["per_case"][2]["scores"], [100, 100])
        self.assertEqual(record["metrics"]["score"], 50)

    async def test_genuine_improvement_still_promotes(self):
        benchmark = {"id": "B", "status": "published", "cases": [{"id": "C1", "prompt": "ignored"}]}
        tree = CandidateTree({"AGENTS.md": "0"})
        v2 = tree.commit(1, {"AGENTS.md": "100"})
        baseline = await evaluate(benchmark, tree.get(1), FileRollout(), NumericJudge(), runs_per_case=2, concurrency=1)
        challenger = await evaluate(benchmark, v2, FileRollout(), NumericJudge(), runs_per_case=2, concurrency=1)
        tree.attach_evaluation(baseline)
        tree.attach_evaluation(challenger)
        result = await update(tree, benchmark, baseline, challenger, RUNTIME)
        self.assertEqual(baseline["per_case"][0]["scores"], [0, 0])
        self.assertEqual(challenger["per_case"][0]["scores"], [100, 100])
        self.assertTrue(result["approved"])
        self.assertEqual(tree.current()["version"], 2)


if __name__ == "__main__":
    unittest.main()