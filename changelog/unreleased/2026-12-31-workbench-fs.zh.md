# Workbench 页面复用 HTTP 的文件响应

- **Date:** 2026-12-31
- **Type:** refactor
- **Scope:** `library/sys`, `library/workbench`, `library/toolchain`, `packages/server`, `packages/cli`

[English](2026-12-31-workbench-fs.md)

Workbench 的页面和 SDK 保留独立路由，由 HTTP 提供文件并处理条件请求。Sys 提供文件系统 helper，不依赖 Workbench。

Agent 完成编辑后主动请求重载，保存文件不会自动重启运行中的处理程序。切换到新版本前由 Toolchain 检查后端和 TSX 页面。Kit 可以直接打开不含 TypeScript 源码的成品包。

应用中心显示当前 Workbench 服务的加载错误，不再通过 `.build/status.json` 跨重启保留。
