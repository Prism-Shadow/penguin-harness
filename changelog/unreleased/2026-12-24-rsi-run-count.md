# Explicit null run counts in TypeScript OPRO and Reflexion

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `rsi`
- **PR:** [#2327](https://github.com/Prism-Shadow/penguin-harness/pull/2327)
- **Issue:** Community [#95](https://github.com/Prism-Shadow/penguin-harness-community/issues/95)

[中文版](2026-12-24-rsi-run-count.zh.md)

TypeScript OPRO and Reflexion rejected an explicit `runs_per_case: null` before calling any port or changing the candidate tree. Omitting the option or passing `undefined` still defaulted to two runs per case.
