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
- `src/repos/` — `ServerSettingsRepo` (implements `Settings`) and
  `UiPrefsRepo` (implements `UiPrefsStore`): the `server_settings` and
  `ui_prefs` tables. Each takes the `Db` capability from
  `@prismshadow/penguin-library-db`.

## The dependency rule

The host loads `@prismshadow/penguin-library-setting` via its ESM default export (`src/index.ts`) into the
same module graph as the other plugins. It supplies settings and UI preferences,
install and remote routes, languages and the start page. The repositories use
the host's `Db`; the plugin opens no database.

The system agent's app data remains with the host.
