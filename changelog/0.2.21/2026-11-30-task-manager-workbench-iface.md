# Align `Workbenches.appCenterIcon` with opaque `IconImage` contract for Task Manager

- **Date:** 2026-11-30
- **Type:** fix
- **Scope:** `server`, `task-manager`
- **PR:** [#1992](https://github.com/Prism-Shadow/penguin-harness/pull/1992)

[中文版](2026-11-30-task-manager-workbench-iface.zh.md)

The server aligned `Workbenches.appCenterIcon` with `Opaque<"IconImage", IconImage>` so the server's workspace-source interface table and plugins' `.d.ts`-built interface tables agree on the `Workbenches` contract, allowing Task Manager to pass `checkIfaces` and mount cleanly.
