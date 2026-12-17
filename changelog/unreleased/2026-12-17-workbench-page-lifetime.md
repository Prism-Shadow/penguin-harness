# Give a recreated workbench a fresh page ID

- **Date:** 2026-12-17
- **Type:** fix
- **Scope:** `library/workbench`
- **PR:** [#2292](https://github.com/Prism-Shadow/penguin-harness/pull/2292)

[Chinese](2026-12-17-workbench-page-lifetime.zh.md)

Fixed a workbench inheriting the previous page's `pageId` when its folder was deleted and recreated under the same name. Disabling and re-enabling a workbench in the same folder still preserves its ID.
