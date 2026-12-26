"""Finding the trace for a run: a host-side mapping from an evaluation's cells to Sessions.

The primitives never copy a Trace into the evaluation record. The rollout port drives the
real Session, so it knows the session_id; the host records which (case, run) cell produced
which Session, and the caller resolves a cell back to its trace through that mapping.

The mapping is created fresh for each evaluate call (one traced_rollout() per call), so
repeated or concurrent evaluations of the same candidate never cross-number: each call
owns its own (case_id, run_index) -> session_id map. A failed run that already opened a
Session stays resolvable, because the rollout records the mapping before the judge runs.

Run from the repository root:
    PYTHONPATH=packages/rsi/python python3 packages/rsi/python/examples/trace_mapping.py
"""

import asyncio
import json

from rsi_simple import CandidateTree, evaluate

BENCHMARK = {
    "id": "synthetic-report",
    "status": "published",
    "cases": [
        {"id": "CASE-001", "prompt": "Write the alpha report."},
        {"id": "CASE-002", "prompt": "Write the beta report."},
    ],
}


class FakeHost:
    """A stand-in for the host's Session + Trace store: unique ids, append-only messages."""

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
    """One rollout port plus its own session map; call once per evaluate()."""
    sessions = {}

    class Rollout:
        async def run(self, input):
            session_id = host.create_session()
            # Record the mapping before anything can fail: a later judge error still
            # leaves this cell resolvable to the Session that ran it.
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


def trace_for(host, sessions, case_id, run_index):
    """The caller's resolution: a record's cell coordinate -> its Session -> its trace."""
    session_id = sessions.get(f"{case_id}#{run_index}")
    return session_id, host.read(session_id) if session_id else None


class Evaluator:
    async def judge(self, input):
        good = "RSI-GOOD-A" if input["case_id"] == "CASE-001" else "RSI-GOOD-B"
        score = 100 if good in input["output"] else 50 if "RSI-OK" in input["output"] else 0
        return {"score": score}


class ExplodingEvaluator:
    async def judge(self, input):
        raise RuntimeError("judge exploded: RSI-DIAG-SECRET")


async def main():
    host = FakeHost()
    tree = CandidateTree({"AGENTS.md": "RSI-OK"})
    prompts = {case["id"]: case["prompt"] for case in BENCHMARK["cases"]}

    # 1. A complete two-case, two-run matrix: every cell resolves to its own Session and trace.
    rollout, sessions = traced_rollout(host)
    record = await evaluate(BENCHMARK, tree.current(), rollout, Evaluator(), runs_per_case=2)
    assert record["metrics"]["score"] == 50
    seen = set()
    for entry in record["per_case"]:
        for run_index in range(len(entry["scores"])):
            session_id, trace = trace_for(host, sessions, entry["case_id"], run_index)
            assert session_id, "every cell has a Session"
            assert session_id not in seen, "each cell is a distinct Session"
            seen.add(session_id)
            assert any(m["text"] == prompts[entry["case_id"]] for m in trace)
            assert any(m["role"] == "assistant" and m["text"] == "RSI-OK" for m in trace)
    # The record carries no trace and no session id — the mapping lives with the host.
    assert "session-" not in json.dumps(record)
    print(f"complete matrix: {len(seen)} cells -> {len(seen)} distinct Sessions, traces readable")

    # 2. A judge that throws after the Session was created: the failed cell still resolves.
    rollout, sessions = traced_rollout(host)
    void_record = await evaluate(BENCHMARK, tree.current(), rollout, ExplodingEvaluator(), runs_per_case=2)
    assert void_record["metrics"] is None
    assert len(void_record["failed_runs"]) == 4
    for failed in void_record["failed_runs"]:
        session_id, trace = trace_for(host, sessions, failed["case_id"], failed["run_index"])
        assert session_id, "a failed run with a created Session stays resolvable"
        assert trace, "its trace is still readable from the host"
        assert "RSI-DIAG-SECRET" in failed["reason"]
    print(f"void matrix: {len(void_record['failed_runs'])} failed cells still resolve to their Sessions")

    # 3. Concurrent and repeated evaluations keep their own numbering (fresh map per call).
    left_rollout, left_sessions = traced_rollout(host)
    right_rollout, right_sessions = traced_rollout(host)
    left_record, right_record = await asyncio.gather(
        evaluate(BENCHMARK, tree.current(), left_rollout, Evaluator(), runs_per_case=2),
        evaluate(BENCHMARK, tree.current(), right_rollout, Evaluator(), runs_per_case=2),
    )
    left_ids = set(left_sessions.values())
    right_ids = set(right_sessions.values())
    assert len(left_ids) == 4 and len(right_ids) == 4
    assert left_ids.isdisjoint(right_ids), "concurrent calls never share a Session"
    assert left_record["evaluation_id"] == right_record["evaluation_id"]
    again_rollout, again_sessions = traced_rollout(host)
    await evaluate(BENCHMARK, tree.current(), again_rollout, Evaluator(), runs_per_case=2)
    again_ids = set(again_sessions.values())
    assert again_ids.isdisjoint(left_ids) and again_ids.isdisjoint(right_ids)
    print("concurrent + duplicate evaluations: three independent mappings, no cross-numbering")


if __name__ == "__main__":
    asyncio.run(main())