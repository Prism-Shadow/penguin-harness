# 为运行中的 Workbench 页面分配服务器作用域 ID

- **Date:** 2026-12-17
- **Type:** refactor
- **Scope:** `library/scope`, `library/workbench`, `amsp`, `core`, `server`
- **PR:** [#2243](https://github.com/Prism-Shadow/penguin-harness/pull/2243)

[English](2026-12-17-workbench-server-scoped-page-ids.md)

将运行中的 Workbench 页面改为在启动时于 `web.db` 中持久化预留带日期的服务器作用域 ID（`page-YYYY-MM-DD-<14-char Base58>`）。

## 细节

- 从未启动过的 Workbench 描述符在只读查询中不含 `pageId` 且不写入预留记录；首次启动失败时会丢弃该内存绑定。
- 已启动过的页面在同一服务器进程内会跨查询、重载及禁用/重新启用周期保留其 `pageId`（禁用期间亦然）；在卸载、检测到外部目录删除、释放 Agent 或服务器重启后会丢弃绑定，下次作为活跃页面启动时预留新 ID。
- 保持既有 Trace 中的旧格式页面来源可读，并将 `@prismshadow/penguin-core` 中的 `formatPageId()` 标记为弃用（见[向后兼容](2026-12-17-backward-compatibility.zh.md)）。
