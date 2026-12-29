# @prismshadow/penguin-library-setting

The settings domain as a library package — #255's restack, step L02.

## What lives here

- `src/setting.ts` — the two mechanism contracts: `Settings` (the admin-level
  key-value store with its typed readers/writers and the write watcher) and
  `UiPrefsStore` (per-user free-form JSON preferences). Declared apart from
  what implements them.
- `src/attachment-limits.ts` — the one place every attachment size number is
  defined; the per-file, per-request and body caps are derived from one
  another here. Pure arithmetic, no dependencies — it lives with the settings
  because the caps it derives ARE settings.
- `src/plugin-module-requests.ts` — the `PluginModuleRequests` contract and
  its row: who asked this server to run a plugin's server module, and what an
  administrator decided (PRFC-0031).
- `src/repos/` — `ServerSettingsRepo` (implements `Settings`),
  `UiPrefsRepo` (implements `UiPrefsStore`) and `PluginModuleRequestsRepo`
  (implements `PluginModuleRequests`): the `server_settings`, `ui_prefs` and
  `plugin_module_requests` tables. Each takes the `Db` capability from
  `@prismshadow/penguin-library-db`.
- `src/plugin-module-preinstalls.ts` and its repo — the
  `PluginModulePreinstalls` contract over the `plugin_module_preinstalls`
  table: the preinstalled built-in modules this server has handled for each
  Project (PRFC-0030). The server also builds the repo with `wire`, outside a
  tree: the one-time listing runs while a generation boots, before its module
  tree exists.

## The dependency rule

The host loads `@prismshadow/penguin-library-setting` via its ESM default export (`src/index.ts`) into the
same module graph as the other plugins. It supplies settings and UI preferences,
the plugin and migration ledgers, install and remote routes, languages and the
start page. The repositories use the host's `Db`; the plugin opens no database.

Before the graph exists, the host still uses the ledger implementations directly
for preinstallation and project migration. The system agent's app data also
remains with the host.
