# 要求真实的 `evaluation_failed` 证据才允许 RSI 门禁淘汰候选

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `rsi`
- **PR:** [#2327](https://github.com/Prism-Shadow/penguin-harness/pull/2327)
- **Issue:** Community [#95](https://github.com/Prism-Shadow/penguin-harness-community/issues/95)

[English](2026-12-30-rsi-failure-evidence-validation.md)

TypeScript 和 Python SDK 的 `update` 门禁将因失败淘汰候选的条件收紧为：顶层 `failure_code` 必须为 `evaluation_failed`，`bundle_sha256` 必须为非空字符串，且 `failed_runs` 至少包含一条合法的 `evaluation_failed` 失败明细。

非评测执行类失败记录（`invalid_request`、`benchmark_invalid`、`version_changed`）以及 `failed_runs` 为空或包含非 `evaluation_failed` 条目的损坏记录，现在都会返回 `incomplete_matrix` 并保持候选树与已晋级版本不变。带有完整 `failed_runs` 证据的真实 `evaluation_failed` 记录仍按原规则淘汰非根候选。
