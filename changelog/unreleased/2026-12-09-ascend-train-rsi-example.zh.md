# 昇腾分布式训练 RSI 示例目录

- **Date:** 2026-12-09
- **Type:** feature
- **Scope:** `examples`
- **PR:** [#2091](https://github.com/Prism-Shadow/penguin-harness/pull/2091)
- **Issue:** [#89](https://github.com/Prism-Shadow/penguin-harness-community/issues/89)

[English](2026-12-09-ascend-train-rsi-example.md)

新增 `examples/ascend-train-rsi/`，收录 Qwen3.8-27B LoRA 在单机 2 × Ascend 950PR 上的 R1–R4 保留补丁、逐轮 RSI 记录与 step-time 报告。本轮为单机双卡结果，不代表多机或融合 kernel 结果。

## 目录内容

- `patches/` —— loader 与三个保留的 monkeypatch 模块、固定基线、`apply.sh` 与 `restore.sh`。
- `rounds/` 与 `experience.jsonl` —— 每次尝试一条记录，包含被拒绝与离线探测的轮次。
- `report.md` —— 诊断、保留改动、数值等价证据与被拒绝方向。
- `assets/` —— 固定评测器、固定训练 harness 与搜索契约。
- `logs/` —— 代表性运行日志子集；不包含 profiler 原始 trace。
