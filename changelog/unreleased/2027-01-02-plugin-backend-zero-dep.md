# Remove direct backend dependencies from the plugin library onto sibling domains

- **Date:** 2027-01-02
- **Type:** refactor
- **Scope:** `library/plugin`, `library/setting`, `library/workbench`, `library/http`, `packages/server`
- **PR:** [#2641](https://github.com/Prism-Shadow/penguin-harness/pull/2641)

[中文版](2027-01-02-plugin-backend-zero-dep.zh.md)

The plugin domain's backend no longer depends directly on the setting, session, workbench, agent, or messaging library packages. The `plugin_module_requests` and `plugin_module_preinstalls` tables, contracts, and repositories moved from `library/setting` into `library/plugin`, shared `WebFiles` and `UI_RUNTIME_DIR` definitions moved to `library/http`, and settings, session, and workbench interactions are injected through narrow ports wired by `packages/server`.
