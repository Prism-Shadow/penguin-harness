# 为运行中的 Workbench 页面分配服务器作用域 ID

- **Date:** 2026-12-17
- **Type:** refactor
- **Scope:** `library/scope`, `library/workbench`, `amsp`, `core`, `server`
- **PR:** [#2243](https://github.com/Prism-Shadow/penguin-harness/pull/2243)

[English](2026-12-17-workbench-server-scoped-page-ids.md)

将运行中的 Workbench 页面改为在启动时于 `web.db` 中持久化预留带日期的服务器作用域 ID（`page-YYYY-MM-DD-<14-char Base58>`）。

## 细节

- 禁用或从未启动过的 Workbench 描述符在只读查询中不含 `pageId` 且不写入预留记录；首次启动失败时会丢弃该内存绑定。
- 运行中的页面在同一服务器进程内会跨查询与重载保留其 `pageId`；在禁用（单个应用或 Agent 级开关）、卸载、检测到外部目录删除、释放 Agent 或服务器重启后会丢弃绑定，下次成功启动时预留新 ID。
- 从内存中的运行绑定透传 `AppCenterShortcut` 的可选 `pageId`（不唤醒未打开的 Workbench），更新 `AppTile` 以区分「上一版本仍在运行的重载失败」与「无运行页面的失败」，并在销毁与释放 Agent 时先清空 `loaded` 与 `pageIds` 再释放模块树。
- 保持既有 Trace 中的旧格式页面来源可读，并将 `@prismshadow/penguin-core` 中的 `formatPageId()` 标记为弃用（见[向后兼容](2026-12-17-backward-compatibility.zh.md)）。
