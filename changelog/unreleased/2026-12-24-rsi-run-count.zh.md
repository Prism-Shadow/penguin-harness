# TypeScript OPRO 和 Reflexion 拒绝空运行次数

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `rsi`
- **PR:** [#2327](https://github.com/Prism-Shadow/penguin-harness/pull/2327)
- **Issue:** Community [#95](https://github.com/Prism-Shadow/penguin-harness-community/issues/95)

[English](2026-12-24-rsi-run-count.md)

TypeScript 的 OPRO 和 Reflexion 在调用任何端口或更改候选树之前就拒绝了显式传入的 `runs_per_case: null`。省略该选项或传入 `undefined` 时，每个用例仍默认运行两次。
