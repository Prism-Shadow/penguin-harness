# Give a recreated workbench a fresh page ID

- **Date:** 2026-12-17
- **Type:** fix
- **Scope:** `library/workbench`
- **PR:** [#2292](https://github.com/Prism-Shadow/penguin-harness/pull/2292)

[Chinese](2026-12-17-workbench-page-lifetime.zh.md)

A workbench reopened after its folder was deleted and recreated now gets a fresh `pageId`, even when its files are identical. Reloading the same live workbench keeps its ID.
