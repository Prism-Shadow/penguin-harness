# 将 Admin 编排与 LiveStreamRegistry 迁离 library/auth

- **Date:** 2026-12-27
- **Type:** refactor
- **Scope:** `library/principal`, `library/auth`, `library/trace`, `server`
- **PR:** [#2544](https://github.com/Prism-Shadow/penguin-harness/pull/2544)

[English](2026-12-27-principal-split-admin.md)

将用户管理契约 `Admin` 与 `ADMIN_USER_ID` 迁入 `@prismshadow/penguin-library-principal`，将跨领域编排的 `AdminService` 与 `/api/admin/users` 路由迁至 `@prismshadow/penguin-server`，并将 `LiveStreamRegistry` 迁入 `@prismshadow/penguin-library-trace` 与 `LiveStreams` 同处维护。从 `@prismshadow/penguin-library-auth` 移除对 `@prismshadow/penguin-library-trace` 的依赖，并清除 `library/auth` 中全部对 `library/project` 与 `library/trace` 的引用。

## 细节

- 在 `library/principal` 根入口导出 `Admin`（`@Interface()`）与 `ADMIN_USER_ID`（保持 `penguin#Admin` DI 接口标识不变），并在 `@prismshadow/penguin-library-auth/service` 保留 `ADMIN_USER_ID` 重导出以维持兼容。
- 将 `AdminService` 迁至 `packages/server/src/services/admin-service.ts`，将 `/api/admin/users` 路由处理内联至 `packages/server/src/http/routes/admin.ts`，并将管理员用户 DTO（`AdminUsersResponse`、`AdminUserCreateRequest`、`AdminUserCreateResponse`、`AdminPasswordResetRequest`）迁至 `packages/server/src/api/types.ts`。
- 将 `LiveStreamRegistry` 从 `library/auth/src/live-streams.ts` 迁入 `library/trace/src/history-stream.ts`（紧邻 `LiveStreams`），将其单元测试迁至 `library/trace/test/live-streams.test.ts`，并将 `packages/server` 导入更新为 `@prismshadow/penguin-library-trace/history-stream`（`IdentityModule` 保持导出 `LiveStreams`）。
- 从 `library/auth/package.json` 移除 `./admin-routes`、`./admin-service`、`./live-streams` 子路径与 `@prismshadow/penguin-library-trace` 依赖，简化 `library/auth/test/standalone-app.ts` 与 `library/auth/vitest.config.ts` 以移除测试专用的 `project` / `scope` 装配，将 `sessionIsLive` 测试保留在 `library/auth/test/session-is-live.test.ts`，并将 `/api/admin/users` 列表省略头像的断言迁至 `packages/server/test/admin-users.test.ts`。
