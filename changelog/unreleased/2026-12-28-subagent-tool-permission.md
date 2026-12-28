# Judge a subagent's tool call by the subagent's own permission level

- **Date:** 2026-12-28
- **Type:** fix
- **Scope:** `packages/core`, `library/session`, `packages/docs`
- **PR:** [#2570](https://github.com/Prism-Shadow/penguin-harness/pull/2570)

[中文版](2026-12-28-subagent-tool-permission.zh.md)

Under the read-only approval mode, a subagent's tool call was judged by the parent's tool of the same name. It is now judged by the subagent's own tool, so a read-write MCP tool asks for approval even when the parent's server of the same name is marked read-only.

## Details

- `ApprovalContext` gained `permission` and, for MCP calls, `target` with the names of the server and the tool. The Web App's server and the CLI both decide by `permission`.
- `EnvironmentInterface` gained the optional `callFacts`.
