# 将 `@prismshadow/penguin-library-db` 作为应用根库插件提供

- **Date:** 2026-12-18
- **Type:** refactor
- **Scope:** `db`, `server`

[English](2026-12-18-library-plugin.md)

Server 从 `@prismshadow/penguin-library-db` 的 ESM 默认导出加载 `DbModule`。普通调用方仍可按名称导入 `Db` 和 `openDatabase`。两者使用同一个包，无需单独的 `./plugin` 入口。

## 细节

- Host 只打开一次 SQLite 连接。`DbModule` 从 `platform.db` 取得这条连接，执行 `DbModule.schemas` 收集的 SQL，再提供 `Db`。
- `RuntimeModule` 仍挂载 `ScopeSchema`、`DataRootModule` 和 `ServerIdentityModule`。加载 Db 插件不会创建第二个数据库。
