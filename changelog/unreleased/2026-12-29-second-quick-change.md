# The second of two quick changes to a list shows too

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2584](https://github.com/Prism-Shadow/penguin-harness/pull/2584)

[中文版](2026-12-29-second-quick-change.zh.md)

When a list such as an Agent's plugins changed twice in quick succession, the page could stay on the state after the first change until it was opened again. It now reads the list once more. A page you come back to also asks again for what is older than two seconds.
