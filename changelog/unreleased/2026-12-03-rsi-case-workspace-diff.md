# Benchmark case detail can attach post-run workspace diff

- **Date:** 2026-12-03
- **Type:** feature
- **Scope:** `rsi-protocol`, `rsi-eval-cell`, `rsi-server`

[中文版](2026-12-03-rsi-case-workspace-diff.zh.md)

Isolated eval runs now emit a `workspace_diff` on `EvalRunResult` (changed and removed paths plus capped output file payloads) without touching benchmark content hashes. `GET /console/v1/benchmarks/:id/cases/:caseId` keeps the existing shape when `exp_id` is omitted; with `exp_id` it merges the selected experiment run diff using optional `round`, `split`, `side`, and `run_index` query parameters.