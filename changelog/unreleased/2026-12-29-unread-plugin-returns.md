# A plugin that could not be read once comes back by itself

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `core`
- **PR:** [#2584](https://github.com/Prism-Shadow/penguin-harness/pull/2584)

[中文版](2026-12-29-unread-plugin-returns.zh.md)

When a file of an installed plugin could not be read for a moment, for example because the server was out of file handles, the plugin or its icon, docs or workbenches stayed missing until the plugin changed or the server restarted. The next request now reads the plugin again.
