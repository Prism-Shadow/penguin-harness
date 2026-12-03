# 被实验引用的 Benchmark 拒绝重导入

- **Date:** 2026-12-03
- **Type:** fix
- **Scope:** `rsi-server`

实验仍引用某个 Benchmark 时，控制台导入路由不再覆盖其目录，而是返回 `409 benchmark_in_use`。该检查在暂存目录替换已存目录之前执行；未被引用的 Benchmark 仍可覆盖导入。

阶段运行与部署现在会把磁盘上的 Benchmark 内容哈希与实验创建时的快照比对；实验创建后题库发生变化时返回 `409 benchmark_drift`，不再以旧身份评测新内容。
