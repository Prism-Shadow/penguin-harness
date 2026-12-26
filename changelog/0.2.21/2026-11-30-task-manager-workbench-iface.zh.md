# 对齐 `Workbenches.appCenterIcon` 的不透明 `IconImage` 契约以兼容 Task Manager

- **Date:** 2026-11-30
- **Type:** fix
- **Scope:** `server`, `task-manager`
- **PR:** [#1992](https://github.com/Prism-Shadow/penguin-harness/pull/1992)

[English](2026-11-30-task-manager-workbench-iface.md)

服务端将 `Workbenches.appCenterIcon` 的返回类型声明为 `Opaque<"IconImage", IconImage>`，使服务端基于源码生成的接口表与插件基于 `.d.ts` 生成的接口表在 `Workbenches` 契约上保持一致，修复加载 Task Manager 时的 `checkIfaces` 不匹配问题。
