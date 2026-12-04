# 实验分片按实验隔离

- **Date:** 2026-12-03
- **Type:** fix
- **Scope:** `rsi-server`

[English](2026-12-03-rsi-split-isolation.md)

实验分片现在存储在各自实验的 state 中，Benchmark 级分片只作为初始模板。`PATCH /split`、Stage 1 的分片锁定与 deploy 按实验串行化。分片两侧必须各至少 1 个 case，单 case Benchmark 在创建实验时被拒绝；某一侧为空时阶段运行不再回退到全量 case。
