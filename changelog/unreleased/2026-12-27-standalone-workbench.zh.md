# 构建并独立打开工作台

- **Date:** 2026-12-27
- **Type:** feature
- **Scope:** `library/toolchain`, `packages/cli`, `packages/server`
- **PR:** [#2559](https://github.com/Prism-Shadow/penguin-harness/pull/2559)

[English](2026-12-27-standalone-workbench.md)

`pek build` 新增了工作台处理器预编译，`--check` 增加了过期产物检查。Onboarding 和 Bento Slides 改用同一条构建路径。

新增了 `penguin workbench open <目录>`，可在本机直接打开可信的预编译工作台，无需启动完整服务或创建 Project 和 Agent。
