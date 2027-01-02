# 消除插件库后端对其他领域包的直接依赖

- **Date:** 2027-01-02
- **Type:** refactor
- **Scope:** `library/plugin`, `library/setting`, `library/workbench`, `library/http`, `packages/server`
- **PR:** [#2641](https://github.com/Prism-Shadow/penguin-harness/pull/2641)

[English](2027-01-02-plugin-backend-zero-dep.md)

插件领域包（`library/plugin`）的后端代码不再直接依赖 setting、session、workbench、agent 或 messaging 领域包。`plugin_module_requests` 和 `plugin_module_preinstalls` 两张账本表、契约与仓库已从 `library/setting` 迁回 `library/plugin`，`WebFiles` 与 `UI_RUNTIME_DIR` 共享定义收敛到 `library/http`，设置存储、会话查询与工作台迁移屏障统一通过窄端口由 `packages/server` 注入。
