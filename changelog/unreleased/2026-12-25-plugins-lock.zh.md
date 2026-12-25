# 将活跃插件统一安装至 `<root>/plugins/` 并通过 `<root>/plugins.lock` 锁定启动清单

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `library/plugin`, `server`

[English](2026-12-25-plugins-lock.md)

将活跃的必需平台插件、内置插件与用户安装插件统一纳入 `<root>/plugins/` 标准前缀管理，并新增 `<root>/plugins.lock`（TOML：`version = 1` 与包含 `name`、`version`、仅供参考的 `integrity` 的 `[[plugins]]`），使启动期无需查 `web.db` 即可从单一目录机械加载全部插件。

## 详情

- 新增 `@prismshadow/penguin-library-plugin/plugins-lock`（`installBuiltinPackage`、`installActiveBuiltins`、`rootPluginBase`、`readPluginsLock`、`writePluginsLock`、`resolvePluginsLockEntries`），复用现有 `placePackage` 与 `file:archives/builtin-*.tgz` 将活跃的必需/内置插件写入 `<root>/plugins/package.json`（后续 `npm install` 不会将其 prune，同时保留管理员手动覆盖安装的版本）并维护 `<root>/plugins.lock`。
- 在 `@prismshadow/penguin-library-plugin/loader` 新增 `loadRootPluginHost`，更新 `packages/server/src/hmr/platform.ts` 与 `packages/server/src/boot.ts`，在 `bootModules` 之前仅从 `<root>/plugins/node_modules/` 按 `<root>/plugins.lock` 加载全部插件；模块树就绪后再通过 DI 仓库对账预装/系统应用模块并刷新锁文件。
- 更新 `readPluginDeclaration`、`PluginServerUninstall`、`plugins-installed` 与 `plugins` 注册表路由，按 `file:archives/builtin-*` 依赖规格识别内置安装项，保持管理员覆盖与卸载语义一致。
- 将 `migrateToRsiWorkbench` 迁入 `Startup.setup()`，在 `DbModule` 完成 schema 初始化后通过 DI `ProjectDataMigrations` 仓库执行。
