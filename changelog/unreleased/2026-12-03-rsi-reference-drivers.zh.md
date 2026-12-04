# 基于 L2 eval 与模型端点的 L3 参考实验驱动

- **Date:** 2026-12-03
- **Type:** feature
- **Scope:** `rsi-server`

[English](2026-12-03-rsi-reference-drivers.md)

新增参考 `ExperimentDrivers`：`evaluateSide` 通过 L2 `eval.run` 生命周期运行每个 case/run，用 OpenAI 兼容模型按 case rubric 给 `final_output` 评分并返回 `SideEvalOutput`；`diagnoseDefects` 聚类 baseline 失分；`proposeCandidate` 由模型文件构造并校验 `SkillBundle`。配置 `RSI_EXPERIMENT_MODEL_URL` 与 `RSI_EXPERIMENT_MODEL` 后，`serve` 自动加载参考驱动。`target_harness` 的 push-only 源在平台 mirror runner 落地前会被拒绝。
