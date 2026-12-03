# 被实验引用的 Benchmark 拒绝重导入

- **Date:** 2026-12-03
- **Type:** fix
- **Scope:** `rsi-server`

实验仍引用某个 Benchmark 时，控制台导入路由不再覆盖其目录，而是返回 `409 benchmark_in_use`。该检查在暂存目录替换已存目录之前执行；未被引用的 Benchmark 仍可覆盖导入。
