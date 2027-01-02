# Open a precompiled Workbench from a directory

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `library/workbench`, `packages/server`, `packages/core`
- **PR:** [#2509](https://github.com/Prism-Shadow/penguin-harness/pull/2509)

[中文版](2026-12-25-workbench-directory-opener.zh.md)

A host can call `Workbench.open(dir)` without creating a Project or Agent first. The package declares its precompiled ESM entry in `package.json` via `main`. The host still supplies any Agent capabilities the app needs.

Use `describe(dir)` to inspect the package without allocating a Page ID. A live page can keep its ID when its code is replaced. Closing and reopening the page allocates a new ID.
