# Proof 审批校验实际运行次数与逐域覆盖

- **Date:** 2026-12-03
- **Type:** fix
- **Scope:** `rsi-server`

[English](2026-12-03-rsi-coverage-gate.md)

Proof 签发现在会在批准前校验每个预期 case 的实际运行次数是否等于 `runs_per_case`（缺失 case 记为 0）、baseline 与 candidate 的逐域覆盖是否对称、runtime 元数据是否完整，以及 case id 是否重复。两侧必须评测同一 holdout case 集。覆盖/运行问题写入 gate reasons；显式 `override_by_user` 仍可放行。
