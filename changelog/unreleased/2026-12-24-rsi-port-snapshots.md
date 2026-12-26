# RSI captured each rollout’s usage before grading

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `rsi`
- **PR:** [#2327](https://github.com/Prism-Shadow/penguin-harness/pull/2327)
- **Issue:** Community [#95](https://github.com/Prism-Shadow/penguin-harness-community/issues/95)

[中文版](2026-12-24-rsi-port-snapshots.zh.md)

Both SDKs captured cost, duration and nested token counts before grading each output. Reusing a rollout result no longer made a more expensive candidate pass the Pareto gate. Sampling also preserved the initial history and each proposal’s files when ports reused buffers.

TypeScript bound each decision and proof to the same records and benchmark throughout asynchronous validation. Both SDKs detached proofs from caller edits and refused malformed evidence without changing the candidate tree.
