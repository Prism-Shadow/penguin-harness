# 修复 RSI 跨 await 入口快照泄漏并对齐非法题号校验

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `rsi`
- **PR:** [#2327](https://github.com/Prism-Shadow/penguin-harness/pull/2327)
- **Issue:** Community [#95](https://github.com/Prism-Shadow/penguin-harness-community/issues/95)

[English](2026-12-29-rsi-entry-snapshot-and-id-parity.md)

TypeScript SDK 的 `evaluate`、`sample`、`oproSearch` 和 `reflexionLoop` 在入口同步解构并固定参数，不再在 `await` 后重读调用方的 `options` 属性。调用 `evaluate(opts)` 后删除 `opts.benchmark`（或其他配置字段）不会再导致正常评测误报 `benchmark_invalid`，也不会在随后的 `update` 中将已晋级版本回退。

Python SDK 的 `evaluate` 改为先校验每个用例的对象结构以及非空字符串 `id`/`prompt`，再用集合检查题号是否重复。传入 `[]`、`{}` 等不可哈希题号时，不再抛出 `TypeError`，而是返回与 TypeScript SDK 一致的结构化 `benchmark_invalid` 记录。
