# Keep Workbench documents in the data directory

- **Date:** 2026-12-31
- **Type:** fix
- **Scope:** `library/workbench`, `packages/server`

[中文版](2026-12-31-workbench-state-data.zh.md)

Workbench and Kit now save the host document as `state.json` in the app's data directory. Opening an existing app moves its old document there unless a file already exists. The host reserves this filename. An existing data document takes precedence over a restored source copy. Kit never takes a document from the package being previewed.

`getState` and `setState` remain available until v0.3.0.
