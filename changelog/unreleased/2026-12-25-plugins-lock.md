# Materialize all plugins under `<root>/plugins/node_modules` and lock via `<root>/plugins.lock`

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `library/plugin`, `server`

[中文版](2026-12-25-plugins-lock.zh.md)

Unified runtime plugin loading onto `<root>/plugins/node_modules/` and added `<root>/plugins.lock` (TOML: `version = 1` + `[[plugins]]` with `name`, `version`, and informational `integrity`) so every active plugin — required platform library plugins, shipped built-ins, and operator-installed plugins — loads from one directory without reading `web.db` before `bootModules`.

## Details

- Added `@prismshadow/penguin-library-plugin/plugins-lock` (`stageBuiltinPackage`, `syncBuiltinPlugins`, `rootPluginBase`, `readPluginsLock`, `writePluginsLock`, `resolvePluginsLockEntries`) to stage required app-root plugins and shipped built-ins atomically into `<root>/plugins/node_modules/` (preserving operator overrides) and maintain `<root>/plugins.lock`.
- Added `loadRootPluginHost` in `@prismshadow/penguin-library-plugin/loader` and updated `packages/server/src/hmr/platform.ts` and `packages/server/src/boot.ts` to load all active plugins strictly from `<root>/plugins/node_modules/` using `<root>/plugins.lock` before `bootModules`, then reconcile preinstalled/system-app listings post-boot through DI repositories.
- Updated `readPluginDeclaration`, `PluginServerUninstall`, and `plugins-installed` routes to recognize staged built-ins (`.penguin-builtin`) under `<root>/plugins/node_modules/` while preserving operator-override semantics.
- Moved `migrateToRsiWorkbench` into `Startup.setup()` so it runs over the DI `ProjectDataMigrations` repository after `DbModule` initializes schemas.
