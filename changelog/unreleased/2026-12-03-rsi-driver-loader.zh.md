# 可在 serve 时加载受信实验驱动

- **Date:** 2026-12-03
- **Type:** feature
- **Scope:** `rsi-server`

[English](2026-12-03-rsi-driver-loader.md)

`penguin-rsi-server serve` 接受 `--experiment-drivers <module>`（或 `RSI_EXPERIMENT_DRIVERS_MODULE`）。模块导出 `createExperimentDrivers(ctx)`，返回 `evaluateSide`、`diagnoseDefects` 和/或 `proposeCandidate`；上下文提供 repo、Benchmark store、adapter client、proof keys、数据目录与时钟。模块缺失或导出非法会在监听前失败；未配置模块时阶段保持 501 fail-closed，`GET /console/v1/session` 反映实际加载的驱动。
