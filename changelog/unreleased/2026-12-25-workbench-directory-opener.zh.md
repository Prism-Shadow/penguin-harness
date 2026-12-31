# 从目录打开预编译的 Workbench

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `library/workbench`, `packages/server`, `packages/core`
- **PR:** [#2509](https://github.com/Prism-Shadow/penguin-harness/pull/2509)

[English](2026-12-25-workbench-directory-opener.md)

Host 可以直接用 `Workbench.open(dir)` 打开预编译的 Workbench，不必先创建 Project 或 Agent。目录中的 `package.json` 通过 `main` 指向 ESM 入口。应用需要的 Agent 能力仍由 Host 提供。

`describe(dir)` 只读取声明，不分配 Page ID。替换运行中页面的代码时可以沿用原 ID；关闭后再打开则分配新 ID。
