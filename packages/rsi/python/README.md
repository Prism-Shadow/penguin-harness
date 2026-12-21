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

## Tests

The frozen vectors in [`../test/vectors.json`](../test/vectors.json) are shared with the
TypeScript suite: both SDKs must reproduce every digest and the full OPRO trajectory.

```sh
PYTHONPATH=packages/rsi/python python3 -m unittest discover -s packages/rsi/python/tests -v
```

Apache-2.0.