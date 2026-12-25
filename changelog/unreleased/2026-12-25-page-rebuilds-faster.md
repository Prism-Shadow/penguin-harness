# An app's page is ready sooner after a change

- **Date:** 2026-12-25
- **Type:** perf
- **Scope:** `workbench`

[中文版](2026-12-25-page-rebuilds-faster.zh.md)

When an Agent changes a page of its app, a page made with the component kit is compiled in a little over half the time, an older one in about three quarters. The compiler no longer looks up again how the server's type files belong together while they stay the same.
