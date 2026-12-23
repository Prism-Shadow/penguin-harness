# rsi-simple (Python SDK)

The Python face of the RSI Simple APIs, wire-compatible with `@prismshadow/rsi` (the
TypeScript SDK in the parent directory). Pure standard library, Python 3.10+, no
dependencies.

The same three primitives (`sample`, `evaluate`, `update`), the same candidate tree and
experience bank, the same two algorithms (`opro_search`, `reflexion_loop`), and the same
canonical-hash formulas (RFC 8785 JCS with ECMAScript number formatting, domain-separated
SHA-256). Ports are duck-typed objects with async methods: `propose`, `run`, `judge`,
`reflect`.

```python
import asyncio
from rsi_simple import CandidateTree, ExperienceBank, opro_search

async def main():
    tree = CandidateTree({"AGENTS.md": "You are a helpful agent."})
    report = await opro_search(
        tree, ExperienceBank(), benchmark, mutation, rollout, evaluator,
        runtime={"provider": "custom", "model_id": "claude-4-8"}, seed=7,
    )
    print(report["best_version"], report["best_metrics"])

asyncio.run(main())
```

A void evaluation's `failed_runs[].reason` carries the raw judge diagnostic for the host to
read; `reflexion_loop` never reflects on a void evaluation, so the diagnostic never reaches
the reflector, the bank or the next proposal. A complete evaluation still banks its lesson.

## Finding the trace for a run

The primitives never copy a Trace into the evaluation record. The rollout port drives the
real Session and may return its `session_id`; the host records which `(case_id, run_index)`
cell opened which Session, and the caller resolves a cell back to its trace through that
mapping. Build the mapping fresh for each `evaluate` call — one rollout factory per call — so
repeated or concurrent evaluations never cross-number; a failed run that already opened a
Session stays resolvable, because the rollout records the mapping before the judge runs.
[`examples/trace_mapping.py`](examples/trace_mapping.py) shows the pattern end to end (a
complete matrix, a failed run, concurrent and duplicate calls):

```sh
PYTHONPATH=packages/rsi/python python3 packages/rsi/python/examples/trace_mapping.py
```

## Tests

The frozen vectors in [`../test/vectors.json`](../test/vectors.json) are shared with the
TypeScript suite: both SDKs must reproduce every digest and the full OPRO trajectory.

```sh
PYTHONPATH=packages/rsi/python python3 -m unittest discover -s packages/rsi/python/tests -v
```

Apache-2.0.