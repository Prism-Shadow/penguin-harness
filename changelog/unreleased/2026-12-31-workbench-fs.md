# Read and list Workbench page files with `WorkbenchFs`

- **Date:** 2026-12-31
- **Type:** refactor
- **Scope:** `library/workbench`, `library/toolchain`, `packages/server`, `packages/cli`

[中文版](2026-12-31-workbench-fs.zh.md)

Workbench serves pages, compiled JavaScript, the page SDK and shared styles through the read-only `WorkbenchFs`, backed by `PhysicalFs` or `MemoryFs`. A request reads one path. The file list does not include the handler, API, declarations or private data.

Workbench watches its folders. Toolchain checks the handler and TSX pages before Workbench replaces a running app. Kit can open a built package without its TypeScript sources.

App Center shows load errors from the running Workbench service. They no longer persist in `.build/status.json` across restarts.
