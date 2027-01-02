# 修复 RSI 跨语言回放误判和无效失败记录导致的候选拒绝

- **Date:** 2026-12-28
- **Type:** fix
- **Scope:** `rsi`
- **PR:** [#2327](https://github.com/Prism-Shadow/penguin-harness/pull/2327)
- **Issue:** Community [#95](https://github.com/Prism-Shadow/penguin-harness-community/issues/95)

[English](2026-12-28-rsi-replay-failed-runs.md)

TypeScript 和 Python SDK 统一了单题标准差的计算方式。两端都将偏差自乘后从左到右累加，交换 JSON 记录时仍精确校验统计值。

`update` 在修改候选树前会检查基线和候选的 `failed_runs`。题号不属于当前基准、轮次不是从零开始的有效整数或同一题的同一轮重复出现时，候选状态保持不变。

当一方评估失败时，`update` 会先校验另一方成功记录的评估 ID、逐题分数和统计值。证据有误时，待审候选不会被拒绝，已晋级的版本也不会被撤回。
