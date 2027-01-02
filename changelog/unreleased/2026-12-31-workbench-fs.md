# Use the shared HTTP file responder for Workbench pages

- **Date:** 2026-12-31
- **Type:** refactor
- **Scope:** `library/sys`, `library/workbench`, `library/toolchain`, `packages/server`, `packages/cli`

[中文版](2026-12-31-workbench-fs.zh.md)

Workbench keeps its page and SDK routes separate. HTTP serves the files and handles conditional requests. Sys provides filesystem helpers without a dependency on Workbench.

The Agent requests a reload after finishing an edit. Saving files does not restart the running handler. Toolchain checks the handler and TSX pages before Workbench replaces a running app. Kit can open a built package without its TypeScript sources.

App Center shows load errors from the running Workbench service. They no longer persist in `.build/status.json` across restarts.
