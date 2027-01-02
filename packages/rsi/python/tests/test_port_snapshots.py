"""Port lifetimes and replay.

- Given reused rollout buffers, when a judge or later run edits them, then each cell
  keeps its own usage and a failed review still voids the matrix.
- Given shared history and files, when proposals edit them, then each version retains
  its own proposal and sees the entry history.
- Given invalid gate options, when submitted, then the candidate stays retryable.
- Given malformed evidence on either side, when replayed, then the tree stays intact.
- Given a sealed override, when inputs or returned regressions change, then the proof verifies.
"""

import asyncio
import json
import unittest
from copy import deepcopy
from pathlib import Path

from rsi_simple import CandidateTree, ExperienceBank, evaluate, sample, update, verify_proof_integrity

BENCHMARK = dict(id="A", status="published", cases=[dict(id="c", prompt="score")])
RUNTIME = dict(provider="mock", model_id="test")
INVALID = json.loads((Path(__file__).resolve().parents[2] / "test" / "invalid-records.json").read_text())


class Ports:
    async def run(self, cell):
        return dict(output=cell["files"]["x"], cost_usd=5, duration_ms=1, tokens=dict(input=30, output=1))

    async def judge(self, cell):
        return dict(score=int(cell["output"]))


async def measure(candidate, port=None):
    return await evaluate(BENCHMARK, candidate, port or Ports(), Ports(), runs_per_case=2, concurrency=1)


class TestPortSnapshots(unittest.IsolatedAsyncioTestCase):
    async def check_usage(self, mode):
        tree = CandidateTree({"x": "50"})
        baseline = await measure(tree.current())
        shared = await Ports().run(tree.current())

        class Reuse:
            async def run(self, cell):
                if mode == "tokens":
                    shared["tokens"]["input"] = 10 if cell["run_index"] else 100
                    return dict(shared)
                shared["cost_usd"] = 1 if cell["run_index"] else 12
                return shared if mode == "result" else deepcopy(shared)

        challenger = await measure(tree.commit(1, {"x": "50"}), Reuse())
        result = await update(tree, BENCHMARK, baseline, challenger, RUNTIME, gate_policy="pareto")
        self.assertEqual(baseline["metrics"]["tokens"]["input"], 60)
        self.assertEqual(challenger["metrics"]["tokens"]["input"], 110 if mode == "tokens" else 60)
        self.assertEqual(challenger["metrics"]["cost_usd"], 10 if mode == "tokens" else 13)
        self.assertEqual(result["reasons"], ["not_pareto_improved"])
        self.assertEqual(tree.current()["version"], 1)

    async def test_reused_tokens(self):
        await self.check_usage("tokens")

    async def test_reused_result(self):
        await self.check_usage("result")

    async def test_fresh_result(self):
        await self.check_usage("fresh")

    async def test_usage_before_concurrent_review(self):
        for fail in (False, True):
            with self.subTest(fail=fail):
                cells = {}

                class Review(Ports):
                    async def run(self, cell):
                        result = await super().run(cell)
                        cells[cell["run_index"]] = result
                        return result

                    async def judge(self, cell):
                        result = cells[cell["run_index"]]
                        result["cost_usd"] = result["duration_ms"] = 0
                        result["tokens"].update(input=0, output=0)
                        await asyncio.sleep(0)
                        if fail and cell["run_index"]:
                            raise ValueError("review")
                        return await super().judge(cell)

                candidate = CandidateTree({"x": "1"}).current()
                record = await evaluate(BENCHMARK, candidate, Review(), Review(), concurrency=2)
                if fail:
                    self.assertIsNone(record["metrics"])
                    self.assertIsNone(record["evaluation_id"])
                    self.assertEqual([f["run_index"] for f in record["failed_runs"]], [1])
                else:
                    self.assertEqual(record["metrics"], dict(score=1, cost_usd=10, duration_ms=2,
                                                             tokens=dict(input=60, output=2)))

    async def test_proposals_capture_history_and_files(self):
        for concurrency in (1, 2):
            with self.subTest(concurrency=concurrency):
                tree = CandidateTree({"x": "0"})
                baseline = await measure(tree.current())
                files, seen = {}, []

                class Mutation:
                    async def propose(self, request):
                        tokens = request["history"][0]["metrics"]["tokens"]
                        seen.append(tokens["input"])
                        baseline["metrics"]["tokens"]["input"] = 55
                        tokens["input"] = 0
                        if len(seen) == 2:
                            await asyncio.sleep(0)
                        files["x"] = str(request["seed"])
                        return files

                children = await sample(tree, Mutation(), ExperienceBank(), 9, 1, history=[baseline],
                                        count=2, concurrency=concurrency)
                self.assertEqual(seen, [60, 60])
                self.assertEqual([tree.get(c["version"])["files"]["x"] for c in children],
                                 ["853534204", "3655922532"])

    async def test_override_proof_owns_its_values(self):
        tree = CandidateTree({"x": "1"})
        baseline = await measure(tree.current())
        challenger = await measure(tree.commit(1, {"x": "0"}))
        runtime = dict(RUNTIME)
        override = dict(approved_by="user", approved_at="today", reason="reviewed", acknowledged_regressions=["c"])
        result = await update(tree, BENCHMARK, baseline, challenger, runtime, override=override)
        runtime["model_id"] = "other"
        override["acknowledged_regressions"].clear()
        baseline["metrics"]["score"] = 0
        challenger["metrics"]["tokens"]["input"] = 1
        result["regressions"][0]["case_id"] = "other"
        self.assertTrue(verify_proof_integrity(result["proof"]))

    async def test_explicit_null_runs(self):
        record = await evaluate(BENCHMARK, CandidateTree({}).current(), Ports(), Ports(), runs_per_case=None)
        self.assertEqual(record["failure_code"], "invalid_request")

    async def test_invalid_gate_options_allow_retry(self):
        for extra in (
            dict(runtime=dict(provider="mock")),
            dict(gate_policy="unknown"),
            dict(override=dict(approved_by=True, approved_at="today", reason="ok", acknowledged_regressions=[])),
        ):
            with self.subTest(extra=extra):
                tree = CandidateTree({"x": "0"})
                baseline = await measure(tree.current())
                challenger = await measure(tree.commit(1, {"x": "1"}))
                before = tree.to_json()
                opts = {"runtime": RUNTIME, **extra}
                result = await update(tree, BENCHMARK, baseline, challenger, **opts)
                self.assertFalse(result["approved"])
                self.assertEqual(tree.to_json(), before)
                retry = await update(tree, BENCHMARK, baseline, challenger, RUNTIME)
                self.assertTrue(retry["approved"])

    async def test_malformed_records_leave_tree_intact(self):
        tree = CandidateTree({"x": "0"})
        pair = [await measure(tree.current()), await measure(tree.commit(1, {"x": "1"}))]
        before = tree.to_json()
        for path, reason, *replacement in INVALID:
            for side in (1, 0):
                with self.subTest(path=path, replacement=replacement, side=side):
                    fresh = CandidateTree.from_json(before)
                    records = deepcopy(pair)
                    target = records[side]
                    *keys, last = [int(k) if k.isdigit() else k for k in path.split(".")]
                    for key in keys:
                        target = target[key]
                    if replacement:
                        target[last] = replacement[0]
                    else:
                        del target[last]
                    result = await update(fresh, BENCHMARK, *records, RUNTIME)
                    self.assertEqual(result["reasons"], [reason])
                    self.assertEqual(fresh.to_json(), before)
