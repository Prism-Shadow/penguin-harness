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

The same reference-isolation guarantees hold as in the TypeScript SDK. `evaluate` captures the
candidate's version and files and the benchmark's id and ordered cases once at entry, before any
callback or digest, so editing the caller's candidate or benchmark mid-run — a prompt, a case id,
the benchmark id, or adding, removing or reordering cases — cannot mix scoring under the sealed
digest or wrongly promote. The tree's `get`, `current`, `commit`, `lineage`, `best`,
`evaluation_of`, `to_json` and `from_json` return deep copies (nested files, scores, metrics and
tokens included); editing a returned, exported or restored value never reaches internal state,
and rollback still matches the original files and score. `sample` gives each proposal its own
version and deep-copied metrics — `failed_runs` and other diagnostics never cross into the
mutation port — and the reflector receives a deep-copied evaluation it may edit or throw on
without affecting the loop. `update` constructs and serializes the proof before promotion, so a
runtime that fails canonicalization throws without moving `current`/`effective`/evaluations and
the approval stays retryable. The bank identities a lesson on `text`, `agent_state_version` and
`benchmark_id` alone, so re-appending a full entry (which carries an `id`) deduplicates. An
integer-valued `runs_per_case` such as `2.0` normalizes to `2` (the evaluation ID spells it `2`,
matching the TypeScript SDK); explicit null, boolean, fractional and non-finite values are rejected.

## Reusing port results

At entry, `sample` copies the history and gives each proposal its own copy. It saves
each file map as soon as the proposal returns. Before calling the judge, `evaluate`
captures the output, cost, duration and both token counts for that run. Sequential calls
can reuse buffers, including the nested `tokens` object. Keep concurrent results separate
until the SDK has read each one.

Python takes the entry snapshot when the coroutine starts running.
`update` compares against the supplied baseline, which may differ from the active version.
Protect stored records and their association with the original file sets. The v1 evaluation
ID and proof omit the file hash. Malformed evidence leaves the tree unchanged. A sealed
proof owns its metrics, runtime, override and regressions.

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