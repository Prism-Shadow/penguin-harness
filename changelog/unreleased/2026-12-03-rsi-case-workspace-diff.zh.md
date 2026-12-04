# Benchmark case 详情可附带运行后工作区 diff

- **Date:** 2026-12-03
- **Type:** feature
- **Scope:** `rsi-protocol`, `rsi-eval-cell`, `rsi-server`

[English](2026-12-03-rsi-case-workspace-diff.md)

隔离评测运行现会在 `EvalRunResult` 上附带 `workspace_diff`（变更与删除路径，以及带上限的输出文件载荷），且不会改变 Benchmark 内容哈希。`GET /console/v1/benchmarks/:id/cases/:caseId` 在未提供 `exp_id` 时保持原有响应结构；提供 `exp_id` 时按可选的 `round`、`split`、`side`、`run_index` 查询参数合并所选实验运行的 diff。