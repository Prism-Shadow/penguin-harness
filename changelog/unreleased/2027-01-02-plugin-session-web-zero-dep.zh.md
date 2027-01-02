# 消除 plugin 与 session 前端之间的互相依赖并归位 Task DTO

- **Date:** 2027-01-02
- **Type:** refactor
- **Scope:** `library/plugin`, `library/session`, `packages/web`
- **PR:** [#2644](https://github.com/Prism-Shadow/penguin-harness/pull/2644)

[English](2027-01-02-plugin-session-web-zero-dep.md)

`library/plugin` 与 `library/session` 不再存在直接互相依赖。`TaskCreateRequest` 和 `TaskInputPart` 已从 `library/plugin/src/types.ts` 迁回 `library/session/src/contract.ts`，`library/session/src/web/` 改为从 `@prismshadow/penguin-library-http/types` 导入 `IconRef`、从 `@prismshadow/penguin-server/api` 导入线协议 DTO，跨库草稿缓存测试已移入 `packages/web/test/`。
