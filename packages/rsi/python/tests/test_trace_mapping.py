"""The host-side trace mapping, mirroring the TypeScript suite's scenarios.

- Given a two-case, two-run matrix, When the caller resolves each cell through the host's
  per-evaluate mapping, Then every cell names a distinct Session whose trace carries that
  case's prompt and output, and the record itself copies no trace or session id.
- Given a judge that throws after the rollout opened a Session, When the matrix voids, Then
  each failed cell still resolves to its Session and the host can still read its trace.
- Given concurrent and repeated evaluations of one candidate, When each call builds its own
  mapping, Then the Session sets are disjoint and no call reads another call's numbering.
"""

import asyncio
import json
import unittest

from rsi_simple import CandidateTree, evaluate

BENCHMARK = {
    "id": "synthetic-report",
    "status": "published",
    "cases": [
        {"id": "CASE-001", "prompt": "Write the alpha report."},
        {"id": "CASE-002", "prompt": "Write the beta report."},
    ],
}
PROMPTS = {case["id"]: case["prompt"] for case in BENCHMARK["cases"]}


class FakeHost:
    def __init__(self):
        self._next = 0
        self._traces = {}

    def create_session(self):
        self._next += 1
        session_id = f"session-{self._next}"
        self._traces[session_id] = []
        return session_id

    def append(self, session_id, message):
        self._traces[session_id].append(message)

    def read(self, session_id):
        return self._traces.get(session_id)


def traced_rollout(host):
    sessions = {}

    class Rollout:
        async def run(self, input):
            session_id = host.create_session()
            sessions[f"{input['case']['id']}#{input['run_index']}"] = session_id
            output = input["files"].get("AGENTS.md", "")
            host.append(session_id, {"role": "user", "text": input["case"]["prompt"]})
            host.append(session_id, {"role": "assistant", "text": output})
            return {
                "output": output,
                "cost_usd": 0.001 * len(output),
                "duration_ms": 10,
                "tokens": {"input": 100, "output": 20},
                "session_id": session_id,
            }

    return Rollout(), sessions


class Evaluator:
    async def judge(self, input):
        good = "RSI-GOOD-A" if input["case_id"] == "CASE-001" else "RSI-GOOD-B"
        score = 100 if good in input["output"] else 50 if "RSI-OK" in input["output"] else 0
        return {"score": score}


class ExplodingEvaluator:
    async def judge(self, input):
        raise RuntimeError("judge exploded: RSI-DIAG-SECRET")


class TestTraceMapping(unittest.IsolatedAsyncioTestCase):
    async def test_every_cell_resolves_to_its_own_session_and_trace(self):
        host = FakeHost()
        tree = CandidateTree({"AGENTS.md": "RSI-OK"})
        rollout, sessions = traced_rollout(host)
        record = await evaluate(BENCHMARK, tree.current(), rollout, Evaluator(), runs_per_case=2)
        self.assertEqual(record["metrics"]["score"], 50)
        seen = set()
        for entry in record["per_case"]:
            for run_index in range(len(entry["scores"])):
                session_id = sessions.get(f"{entry['case_id']}#{run_index}")
                self.assertTrue(session_id)
                self.assertNotIn(session_id, seen)
                seen.add(session_id)
                trace = host.read(session_id)
                self.assertTrue(any(m["text"] == PROMPTS[entry["case_id"]] for m in trace))
                self.assertTrue(any(m["role"] == "assistant" and m["text"] == "RSI-OK" for m in trace))
        self.assertEqual(len(seen), 4)
        self.assertNotIn("session-", json.dumps(record))

    async def test_failed_run_still_resolves_to_the_session_it_opened(self):
        host = FakeHost()
        tree = CandidateTree({"AGENTS.md": "RSI-OK"})
        rollout, sessions = traced_rollout(host)
        record = await evaluate(BENCHMARK, tree.current(), rollout, ExplodingEvaluator(), runs_per_case=2)
        self.assertIsNone(record["metrics"])
        self.assertEqual(record["failure_code"], "evaluation_failed")
        self.assertEqual(len(record["failed_runs"]), 4)
        for failed in record["failed_runs"]:
            session_id = sessions.get(f"{failed['case_id']}#{failed['run_index']}")
            self.assertTrue(session_id)
            trace = host.read(session_id)
            self.assertIsNotNone(trace)
            self.assertGreater(len(trace), 0)
            self.assertIn("RSI-DIAG-SECRET", failed["reason"])
        self.assertNotIn("session-", json.dumps(record))

    async def test_concurrent_and_repeated_evaluations_never_cross_number(self):
        host = FakeHost()
        tree = CandidateTree({"AGENTS.md": "RSI-OK"})
        left_rollout, left_sessions = traced_rollout(host)
        right_rollout, right_sessions = traced_rollout(host)
        left_record, right_record = await asyncio.gather(
            evaluate(BENCHMARK, tree.current(), left_rollout, Evaluator(), runs_per_case=2),
            evaluate(BENCHMARK, tree.current(), right_rollout, Evaluator(), runs_per_case=2),
        )
        left_ids = set(left_sessions.values())
        right_ids = set(right_sessions.values())
        self.assertEqual(len(left_ids), 4)
        self.assertEqual(len(right_ids), 4)
        self.assertTrue(left_ids.isdisjoint(right_ids))
        self.assertEqual(left_record["evaluation_id"], right_record["evaluation_id"])
        for entry in left_record["per_case"]:
            for run_index in range(len(entry["scores"])):
                session_id = left_sessions[f"{entry['case_id']}#{run_index}"]
                self.assertIn(session_id, left_ids)
                self.assertNotIn(session_id, right_ids)
        again_rollout, again_sessions = traced_rollout(host)
        await evaluate(BENCHMARK, tree.current(), again_rollout, Evaluator(), runs_per_case=2)
        again_ids = set(again_sessions.values())
        self.assertTrue(again_ids.isdisjoint(left_ids))
        self.assertTrue(again_ids.isdisjoint(right_ids))


if __name__ == "__main__":
    unittest.main()