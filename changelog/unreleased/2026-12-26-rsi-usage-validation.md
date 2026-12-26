# Per-rollout usage validation and input hardening across both RSI SDKs

- **Date:** 2026-12-26
- **Type:** fix
- **Scope:** `rsi`
- **PR:** [#2327](https://github.com/Prism-Shadow/penguin-harness/pull/2327)
- **Issue:** Community [#95](https://github.com/Prism-Shadow/penguin-harness-community/issues/95)

[中文版](2026-12-26-rsi-usage-validation.zh.md)

`evaluate` now validates each rollout's usage fields before grading and aggregation in both TypeScript and Python, voiding negative values, explicit `null`/`None`, booleans, non-finite numbers, and non-integer token counts rather than letting negative counts cancel or treating unknown cost as zero. `update`, the primitives, the reference algorithms, `CandidateTree`, and `ExperienceBank` also enforce matching numeric, option, evidence, and persistence checks across both SDKs.
