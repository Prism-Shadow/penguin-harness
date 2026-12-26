# 将用户身份契约与仓储抽离至 library/principal

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `library/principal`, `library/auth`, `server`
- **PR:** [#2499](https://github.com/Prism-Shadow/penguin-harness/pull/2499)

[English](2026-12-25-library-principal.md)

将持久化用户目录契约（`Users`）、SQLite 仓储（`UsersRepo`、`UserRow`）及公开用户信息投影（`UserInfo`、`toUserInfo`）从 `@prismshadow/penguin-library-auth` 抽离为基于 `@prismshadow/penguin-library-db` 的独立包 `@prismshadow/penguin-library-principal`，并同步更新全仓消费方、`tsconfig` 路径映射与服务端 Vitest 别名。

## 细节

- 新增 `library/principal`，由根入口导出 `Users`、`UsersRepo`、`UserRow`、`UserInfo` 与 `toUserInfo`，生产依赖仅包含 `@prismshadow/penguin-core` 与 `@prismshadow/penguin-library-db`。
- 从 `@prismshadow/penguin-library-auth` 移除 `Users`、`UserInfo`、`toUserInfo`、`library/auth/src/repos/users.ts` 及 `./repos/users` 子路径导出，auth 内部服务、路由、中间件与 CLI 工具改为从 `@prismshadow/penguin-library-principal` 导入。
- 迁移 `library/http`、`library/plugin`、`library/project`、`library/organization`、`library/agent`、`library/setting`、`library/platform`、`packages/server` 与 `plugins/browser-automation` 中的全部引用，保持 `@prismshadow/penguin-server/api`（`UserInfo`）、`@prismshadow/penguin-server/plugin`（`Users`）以及 `penguin#Users` DI 接口标识不变。
