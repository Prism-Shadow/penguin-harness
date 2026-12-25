# 统一插件物化至 `<root>/plugins/node_modules` 并通过 `<root>/plugins.lock` 锁定启动清单

- **日期：** 2026-12-25
- **类型：** feature
- **范围：** `library/plugin`, `server`

[English](2026-12-25-plugins-lock.md)

将必需的平台应用插件、内置插件与用户安装插件统一物化至 `<root>/plugins/node_modules/`，并新增 `<root>/plugins.lock`（TOML：`version = 1` 与包含 `name`、`version`、仅供参考的 `integrity` 的 `[[plugins]]`），使启动期无需查 `web.db` 即可从单一目录机械加载全部插件。

## 详情

- 新增 `@prismshadow/penguin-library-plugin/plugins-lock`（`stageBuiltinPackage`、`syncBuiltinPlugins`、`rootPluginBase`、`readPluginsLock`、`writePluginsLock`、`resolvePluginsLockEntries`），将必需的平台插件与内置插件原子同步到 `<root>/plugins/node_modules/`（保留管理员手动覆盖安装的版本）并维护 `<root>/plugins.lock`。
- 在 `@prismshadow/penguin-library-plugin/loader` 新增 `loadRootPluginHost`，更新 `packages/server/src/hmr/platform.ts` 与 `packages/server/src/boot.ts`，在 `bootModules` 之前仅从 `<root>/plugins/node_modules/` 按 `<root>/plugins.lock` 加载全部插件；模块树就绪后再通过 DI 仓库对账预装/系统应用模块并刷新锁文件。
- 更新 `readPluginDeclaration`、`PluginServerUninstall` 与 `plugins-installed` 路由，识别 `<root>/plugins/node_modules/` 下的内置物化标记（`.penguin-builtin`），保持管理员覆盖与卸载语义一致。
- 将 `migrateToRsiWorkbench` 迁入 `Startup.setup()`，在 `DbModule` 完成 schema 初始化后通过 DI `ProjectDataMigrations` 仓库执行。
