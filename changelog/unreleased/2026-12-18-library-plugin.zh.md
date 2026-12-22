# 将 `@prismshadow/penguin-library-db` 作为应用根库插件提供

- **Date:** 2026-12-18
- **Type:** refactor
- **Scope:** `db`, `server`

[English](2026-12-18-library-plugin.md)

将 `@prismshadow/penguin-library-db` 通过 `./plugin` 约定作为应用根库插件提供，复用宿主管理的 `platform.db` SQLite 连接提供 `DbModule`，未引入第二个数据库，也未改变启动顺序。

## 细节

- 将 `Db`、`DbSlots`、`DbModule` 和 `PLATFORM_DB_RESOURCE_ID` 拆分到 `library/db/src/module.ts`，并在 `library/db/src/index.ts` 中保持原有再导出。
- 调整 `DbModule`，使其构造函数接收可选的 `DatabaseSync` 参数，作为插件启动时从 `ClassCtx.resources` 获取宿主 `platform.db` 资源，并在发布 `Db` 前继续执行 `DbModule.schemas` 槽位贡献。
- 新增 `library/db/src/plugin.ts` 与 `library/db/tsconfig.plugin.json`，并在 `library/db/package.json` 中增加 `./plugin` 导出、`ifaces.json` 打包配置以及 `scripts/lib/app-plugins.mjs` 构建步骤。
- 调整 `packages/server/src/platform.ts`，在 `RuntimeModule` 下直接挂载 `ScopeSchema`、`DataRootModule` 与 `ServerIdentityModule`，由 `@prismshadow/penguin-library-db` 应用根插件提供 `DbModule`（`Db`）。
- 扩展 `packages/server/test/app-settings-plugin.test.ts`，覆盖 `@prismshadow/penguin-library-db` 必需插件校验、单一权威数据库上的 `Db` 解析、`DbModule.schemas` 槽位贡献以及按名称替换 `DbModule`。
