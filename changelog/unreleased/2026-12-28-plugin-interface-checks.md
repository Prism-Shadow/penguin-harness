# Speed up interface checks during plugin reloads

- **Date:** 2026-12-28
- **Type:** fix
- **Scope:** `library/http`
- **PR:** [#2568](https://github.com/Prism-Shadow/penguin-harness/pull/2568)

[中文版](2026-12-28-plugin-interface-checks.zh.md)

Plugin reloads no longer recheck TypeScript’s standard library on every interface comparison. The checker still reports errors inside either declaration, even when the two sides are identical.
