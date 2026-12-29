# A shipped plugin stays listed while it is active

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `library/plugin`
- **PR:** [#2088](https://github.com/Prism-Shadow/penguin-harness/pull/2088)

[中文版](2026-12-29-shipped-plugin-stays-listed.zh.md)

A plugin that Penguin ships stayed in the plugin list with its own name while it was active. Since active plugins load from `<root>/plugins/`, their copy there had been taken for one that an administrator installed: some lost their entry, others offered an update, and a new Project got none of their starting files.
