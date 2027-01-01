# 从 App Center 打开 Agent 的工作台列表

- **Date:** 2026-12-31
- **Type:** refactor
- **Scope:** `library/workbench`, `library/workspace`, `library/session`, `packages/web`

[English](2026-12-31-workbench-web-ownership.md)

App Center 接管了 `/apps?workbenches=…` 的 Agent 工作台列表、窗口识别和退出全屏。Workspace 通过与应用网格相同的路由展示列表。工作台更新仍通过已有用户事件流通知 Agent 列表，即使没有打开应用窗口也会刷新。
