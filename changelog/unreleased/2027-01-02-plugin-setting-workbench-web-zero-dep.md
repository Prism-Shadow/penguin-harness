# Remove mutual web dependencies between plugin, setting, and workbench

- **Date:** 2027-01-02
- **Type:** refactor
- **Scope:** `library/plugin`, `library/setting`, `library/workbench`, `packages/web`
- **PR:** [#2642](https://github.com/Prism-Shadow/penguin-harness/pull/2642)

[中文版](2027-01-02-plugin-setting-workbench-web-zero-dep.zh.md)

The plugin, setting, and workbench web halves no longer import each other directly. The Plugins page opens the Settings dialog through `requestSettings` (extended with optional `scopeId`) instead of mounting `SettingsDialog` directly, the settings web UI keeps all settings pages together in `library/setting` while reading wire DTO types from `@prismshadow/penguin-server/api`, the legacy `/benchmark` redirect calls `installOnAgent` via `@prismshadow/penguin-web/internal-hub`, and `agent-plugin-groups.ts` reads `WorkbenchInfo` from `@prismshadow/penguin-server/api`.
