# RSI 在评分前记录每次运行的用量

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `rsi`
- **PR:** [#2327](https://github.com/Prism-Shadow/penguin-harness/pull/2327)
- **Issue:** Community [#95](https://github.com/Prism-Shadow/penguin-harness-community/issues/95)

[English](2026-12-24-rsi-port-snapshots.md)

两套 SDK 都在评分前记录了每次运行的费用、耗时和嵌套的 token 计数。复用运行结果时，开销更高的候选不再误过 Pareto 门禁。采样时即使端口复用缓冲区，也保留了初始历史和每份提案各自的文件。

TypeScript 在异步校验期间用同一组评测记录和基准做决定并生成证明。两套 SDK 都隔离了调用方对证明内容的影响，遇到畸形证据时拒绝晋升并保持候选树不变。
