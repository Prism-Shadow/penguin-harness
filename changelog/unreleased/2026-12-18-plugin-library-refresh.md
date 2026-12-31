# Plugin installation continues after the library refreshes

- **Date:** 2026-12-18
- **Type:** fix
- **Scope:** `library/plugin`, `web`
- **PR:** [#2279](https://github.com/Prism-Shadow/penguin-harness/pull/2279)

[中文版](2026-12-18-plugin-library-refresh.zh.md)

When several plugins finish downloading together, each install reads the updated library before adding the plugin to the selected Agent. A failed read is retried automatically. If the wait times out, Retry resumes the Agent step without downloading the package again.
