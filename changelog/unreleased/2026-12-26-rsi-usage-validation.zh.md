# 两端 RSI SDK 逐次校验用量并加固输入与状态校验

- **Date:** 2026-12-26
- **Type:** fix
- **Scope:** `rsi`
- **PR:** [#2327](https://github.com/Prism-Shadow/penguin-harness/pull/2327)
- **Issue:** Community [#95](https://github.com/Prism-Shadow/penguin-harness-community/issues/95)

[English](2026-12-26-rsi-usage-validation.md)

TypeScript 与 Python 两端的 `evaluate` 现已在评分与汇总前逐次校验每次 rollout 的用量字段，对负数、显式 `null`/`None`、布尔值、非有限数及非整数 Token 计数统一作废整次评测记录，避免负数相互抵消或把未知费用当成免费。`update`、原语、参考算法、`CandidateTree` 与 `ExperienceBank` 也在两端统一补齐了选项、证据与持久化校验。
