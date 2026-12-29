# Many requests at once no longer each check the plugin library

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `core`
- **PR:** [#2584](https://github.com/Prism-Shadow/penguin-harness/pull/2584)

[中文版](2026-12-29-library-checked-once.zh.md)

Every request that needed the plugin library while a page opened checked all plugin files for itself, so ten requests at once made ten checks and waited for one another. Requests that arrive during a check now share the next one. An edited plugin still shows on the next request.
