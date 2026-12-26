# Install active plugins into `<root>/plugins/` and lock boot via `<root>/plugins.lock`

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `library/plugin`, `server`

[中文版](2026-12-25-plugins-lock.zh.md)

Unified runtime plugin loading onto `<root>/plugins/` and added `<root>/plugins.lock` (TOML: `version = 1` + `[[plugins]]` with `name`, `version`, and informational `integrity`) so every active plugin — required platform library plugins, shipped built-ins, and operator-installed plugins — installs through the standard prefix manifest and loads from one directory without reading `web.db` before `bootModules`.

## Details

- Added `@prismshadow/penguin-library-plugin/plugins-lock` (`installBuiltinPackage`, `installActiveBuiltins`, `rootPluginBase`, `readPluginsLock`, `writePluginsLock`, `resolvePluginsLockEntries`) to install active required/built-in plugins into `<root>/plugins/` via `placePackage` with local `file:archives/builtin-*.tgz` dependencies in `<root>/plugins/package.json` (so later `npm install` runs never prune them and operator overrides remain intact) and maintain `<root>/plugins.lock`.
- Added `loadRootPluginHost` in `@prismshadow/penguin-library-plugin/loader` and updated `packages/server/src/hmr/platform.ts` and `packages/server/src/boot.ts` to load all active plugins strictly from `<root>/plugins/node_modules/` using `<root>/plugins.lock` before `bootModules`, then reconcile preinstalled/system-app listings post-boot through DI repositories.
- Updated `readPluginDeclaration`, `PluginServerUninstall`, `plugins-installed`, and `plugins` registry routes to recognize harness-staged built-in archive specs (`file:archives/builtin-*`) while preserving operator-override and uninstall semantics.
- Moved `migrateToRsiWorkbench` into `Startup.setup()` so it runs over the DI `ProjectDataMigrations` repository after `DbModule` initializes schemas.
