# Load workspace file operations from the workspace plugin

- **Date:** 2026-12-17
- **Type:** refactor
- **Scope:** `library/workspace`, `server`
- **PR:** [#2293](https://github.com/Prism-Shadow/penguin-harness/pull/2293)

[Chinese](2026-12-17-workspace-files-plugin.zh.md)

Moved `WorkspaceFiles` out of the server bundle so the plugin can update file operations without restarting the server. The server still handles desktop file reveal and preview tokens.
