# 将 UserDrafts 存储、表结构与路由从 library/auth 迁入 library/workspace

- **Date:** 2027-01-02
- **Type:** refactor
- **Scope:** `library/workspace`, `library/auth`, `library/agent`, `library/session`, `library/project`, `library/organization`, `server`
- **PR:** [#2639](https://github.com/Prism-Shadow/penguin-harness/pull/2639)

[English](2027-01-02-user-drafts-to-workspace.md)

将未发送草稿的持久化与路由（`UserDraftsStore`、`UserDraftsRepo`、`user_drafts` DDL 及 `GET|PATCH /api/me/drafts`）从 `@prismshadow/penguin-library-auth` 迁回 `@prismshadow/penguin-library-workspace`，并移除 `UserDraftsRepo` 对上游 `sessions` 表的逆向 SQL 子查询。

## 细节

- 在 `@prismshadow/penguin-library-workspace` 新增 `UserDraftsStore`、`UserDraftsRepo`、`WORKSPACE_SCHEMA` / `WorkspaceSchema` 与 `draftsRoutes`，并通过 `WorkspaceSchema` 与 `UserDraftsModule` 注册。
- 用 `deleteBySessions(sessionIds)` 与 `deleteByProject(projectId, sessionIds?)` 替换 `UserDraftsStore.deleteByAgent` 及跨表 `SELECT session_id FROM sessions` 子查询，由 `library/agent` 与 `library/project` 从 `SessionIndex` 显式传入会话 ID。
- 消除 `library/workspace` 对 `library/auth` 的未声明 `DraftWrite` 导入，并更新所有消费方与服务端数据库测试接入 `WORKSPACE_SCHEMA`。
