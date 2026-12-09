# 昇腾推理 RSI 示例目录

- **Date:** 2026-11-19
- **Type:** feature
- **Scope:** `examples`
- **PR:** [#1627](https://github.com/Prism-Shadow/penguin-harness/pull/1627)
- **Issue:** [#88](https://github.com/Prism-Shadow/penguin-harness-community/issues/88)

[English](2026-11-19-ascend-inference-rsi-example.md)

新增 `examples/ascend-inference-rsi/`，收录 Qwen3.8-27B 在 2 × Ascend 950PR 节点上的框架级 serving-mode 补丁、逐轮 RSI 记录及吞吐/时延报告。本轮仅使用 NPU 0 服务，不代表多卡扩展结果；这是阶段性结果。

## 目录内容

- `patches/` —— 保留的框架级 serving-mode 补丁、固定基线 commit、`apply.sh` 与 `restore.sh`。
- `rounds/` 与 `experience.jsonl` —— 每轮一条记录，包含被拒绝的轮次。
- `report.md` —— 吞吐与时延报告，附正确性与噪声结果。
- `assets/` —— 固定 prompt 集、benchmark 调用方式与评测入口。
