# Read the same Workbench files in a browser and from a site listing

- **Date:** 2026-12-31
- **Type:** refactor
- **Scope:** `library/workbench`, `library/toolchain`, `packages/server`, `packages/cli`

[中文版](2026-12-31-workbench-site.zh.md)

Workbench serves pages, compiled JavaScript, the page SDK and shared styles through a read-only site. A request reads one path. Listing the site does not include the handler, API, declarations or private data.

Toolchain watches source and checks the handler and TSX pages before Workbench replaces a running app. Kit can open a built package without its TypeScript sources.

App Center shows load errors from the running Workbench service. They no longer persist in `.build/status.json` across restarts.
